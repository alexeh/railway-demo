import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { z } from 'zod';
import { Cache } from './redis';
import { Db } from './db';
import { Storage } from './storage';
import { badRequest, notFound } from './errors';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UNKNOWN_SPECIES_FAMILY = 'Unknown';

export const SEARCH_CACHE_PREFIX = 'trees:search:';
export const SEARCH_CACHE_PATTERN = `${SEARCH_CACHE_PREFIX}*`;
export const CACHE_TTL_SECONDS = 30;
export const MAX_QUERY_LENGTH = 200;

export const CreateTreeSchema = z.object({
  species: z.string().trim().min(1).max(200),
  plantedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'plantedAt must be a YYYY-MM-DD date'),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  notes: z.string().trim().max(2000).nullish(),
  plotCode: z.string().trim().min(1).max(100).nullish(),
  farmerName: z.string().trim().min(1).max(200).nullish(),
});

export type CreateTreeInput = z.infer<typeof CreateTreeSchema>;

export type Tree = {
  id: string;
  species: string;
  speciesCommonName: string;
  plantedAt: string;
  latitude: number;
  longitude: number;
  notes: string | null;
  plot: string;
  plotAreaHa: number;
  project: string;
  organisation: string;
  farmer: string | null;
  measurementCount: number;
  latestHeightCm: number | null;
  latestHealth: string | null;
  photoKey: string | null;
  photoUrl: string | null;
  createdAt: string;
};

type TreeRow = {
  id: string;
  species: string;
  species_common_name: string;
  planted_at: string;
  latitude: number;
  longitude: number;
  notes: string | null;
  plot_code: string;
  plot_area_ha: number;
  project_name: string;
  organisation_name: string;
  farmer_name: string | null;
  measurement_count: number;
  latest_height_cm: number | null;
  latest_health: string | null;
  photo_key: string | null;
  created_at: string;
};

const TREE_COLUMNS = `
  id::text as id,
  species,
  species_common_name,
  to_char(planted_at, 'YYYY-MM-DD') as planted_at,
  latitude::float8 as latitude,
  longitude::float8 as longitude,
  notes,
  plot_code,
  plot_area_ha::float8 as plot_area_ha,
  project_name,
  organisation_name,
  farmer_name,
  measurement_count::int as measurement_count,
  latest_height_cm::int as latest_height_cm,
  latest_health,
  photo_key,
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at
`;

@Injectable()
export class TreesService {
  constructor(
    private readonly db: Db,
    private readonly cache: Cache,
    private readonly storage: Storage,
  ) {}

  async list(baseUrl: string): Promise<{ trees: Tree[]; ms: number }> {
    const startedAt = Date.now();

    const rows = await this.db.query<TreeRow>(
      `select ${TREE_COLUMNS} from tree_overview order by created_at desc, id desc`,
    );

    return {
      trees: rows.map((row) => this.toTree(row, baseUrl)),
      ms: Date.now() - startedAt,
    };
  }

  async search(
    rawQuery: unknown,
    baseUrl: string,
  ): Promise<{ trees: Tree[]; query: string; cached: boolean; ms: number }> {
    const startedAt = Date.now();
    const query = this.parseQuery(rawQuery);
    const key = `${SEARCH_CACHE_PREFIX}${query.toLowerCase()}`;

    const hit = await this.cache.get<TreeRow[]>(key);
    if (hit !== null) {
      return {
        trees: hit.map((row) => this.toTree(row, baseUrl)),
        query,
        cached: true,
        ms: Date.now() - startedAt,
      };
    }

    const rows = await this.db.query<TreeRow>(
      `select ${TREE_COLUMNS}
         from tree_overview
        where species ilike $1
           or species_common_name ilike $1
           or plot_code ilike $1
           or project_name ilike $1
           or organisation_name ilike $1
           or coalesce(farmer_name, '') ilike $1
        order by created_at desc, id desc`,
      [`%${query}%`],
    );
    await this.cache.set(key, rows, CACHE_TTL_SECONDS);

    return {
      trees: rows.map((row) => this.toTree(row, baseUrl)),
      query,
      cached: false,
      ms: Date.now() - startedAt,
    };
  }

  async create(body: unknown, baseUrl: string): Promise<Tree> {
    const parsed = CreateTreeSchema.safeParse(body);
    if (!parsed.success) throw badRequest(this.describe(parsed.error));

    const input: CreateTreeInput = parsed.data;
    const speciesId = await this.resolveSpecies(input.species);
    const plotId = await this.resolvePlot(input.plotCode ?? null);
    const farmerId = await this.resolveFarmer(plotId, input.farmerName ?? null);

    const inserted = await this.db.query<{ id: string }>(
      `insert into trees
         (plot_id, species_id, farmer_id, planted_at, latitude, longitude, notes)
       values ($1, $2, $3, $4::date, $5, $6, $7)
       returning id::text as id`,
      [
        plotId,
        speciesId,
        farmerId,
        input.plantedAt,
        input.latitude,
        input.longitude,
        input.notes ?? null,
      ],
    );

    const created = inserted[0];
    if (created === undefined) throw badRequest('the tree could not be created');

    await this.cache.delByPattern(SEARCH_CACHE_PATTERN);
    return this.load(created.id, baseUrl);
  }

  async attachPhoto(
    id: string,
    file: Express.Multer.File | undefined,
    baseUrl: string,
  ): Promise<Tree> {
    const treeId = this.parseId(id);
    if (file === undefined) throw badRequest('a file field is required');
    if (!file.mimetype.startsWith('image/')) {
      throw badRequest('the uploaded file must be an image');
    }

    const existing = await this.db.query<{ id: string }>(
      'select id::text as id from trees where id = $1',
      [treeId],
    );
    if (existing.length === 0) throw notFound('tree not found');

    const key = `trees/${treeId}/${randomUUID()}${extname(file.originalname).toLowerCase()}`;
    await this.storage.put(key, file.buffer, file.mimetype);

    await this.db.query(
      `insert into tree_photos (tree_id, storage_key, content_type, bytes)
       values ($1, $2, $3, $4)`,
      [treeId, key, file.mimetype, file.buffer.length],
    );

    await this.cache.delByPattern(SEARCH_CACHE_PATTERN);
    return this.load(treeId, baseUrl);
  }

  async photoUrl(id: string): Promise<string> {
    const treeId = this.parseId(id);
    const rows = await this.db.query<{ photo_key: string | null }>(
      'select photo_key from tree_overview where id = $1',
      [treeId],
    );

    const row = rows[0];
    if (row === undefined) throw notFound('tree not found');
    if (row.photo_key === null) throw notFound('this tree has no photo');

    return this.storage.presignedUrl(row.photo_key);
  }

  private async load(id: string, baseUrl: string): Promise<Tree> {
    const rows = await this.db.query<TreeRow>(
      `select ${TREE_COLUMNS} from tree_overview where id = $1`,
      [id],
    );

    const row = rows[0];
    if (row === undefined) throw notFound('tree not found');
    return this.toTree(row, baseUrl);
  }

  private async resolveSpecies(scientificName: string): Promise<string> {
    const rows = await this.db.query<{ id: string }>(
      `insert into species (scientific_name, common_name, family)
       values ($1, $1, $2)
       on conflict (scientific_name)
         do update set scientific_name = excluded.scientific_name
       returning id::text as id`,
      [scientificName, UNKNOWN_SPECIES_FAMILY],
    );

    const row = rows[0];
    if (row === undefined) {
      throw badRequest(`the species "${scientificName}" could not be resolved`);
    }
    return row.id;
  }

  private async resolvePlot(plotCode: string | null): Promise<string> {
    if (plotCode !== null) {
      const rows = await this.db.query<{ id: string }>(
        'select id::text as id from plots where code = $1',
        [plotCode],
      );
      const row = rows[0];
      if (row === undefined) throw badRequest(`no plot with code "${plotCode}"`);
      return row.id;
    }

    const fallback = await this.db.query<{ id: string }>(
      'select id::text as id from plots order by code asc limit 1',
    );
    const row = fallback[0];
    if (row === undefined) {
      throw badRequest(
        'there are no plots yet, so a tree cannot be planted; seed the database first',
      );
    }
    return row.id;
  }

  private async resolveFarmer(
    plotId: string,
    farmerName: string | null,
  ): Promise<string | null> {
    if (farmerName === null) return null;

    const existing = await this.db.query<{ id: string }>(
      `select f.id::text as id
         from farmers f
         join plots p on p.project_id = f.project_id
        where p.id = $1 and lower(f.full_name) = lower($2)
        order by f.created_at asc
        limit 1`,
      [plotId, farmerName],
    );
    const found = existing[0];
    if (found !== undefined) return found.id;

    const created = await this.db.query<{ id: string }>(
      `insert into farmers (project_id, full_name, joined_on)
       select p.project_id, $2, current_date from plots p where p.id = $1
       returning id::text as id`,
      [plotId, farmerName],
    );
    const row = created[0];
    if (row === undefined) {
      throw badRequest(`the farmer "${farmerName}" could not be resolved`);
    }
    return row.id;
  }

  private toTree(row: TreeRow, baseUrl: string): Tree {
    return {
      id: row.id,
      species: row.species,
      speciesCommonName: row.species_common_name,
      plantedAt: row.planted_at,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      notes: row.notes,
      plot: row.plot_code,
      plotAreaHa: Number(row.plot_area_ha),
      project: row.project_name,
      organisation: row.organisation_name,
      farmer: row.farmer_name,
      measurementCount: Number(row.measurement_count),
      latestHeightCm:
        row.latest_height_cm === null ? null : Number(row.latest_height_cm),
      latestHealth: row.latest_health,
      photoKey: row.photo_key,
      photoUrl:
        row.photo_key === null ? null : `${baseUrl}/trees/${row.id}/photo`,
      createdAt: row.created_at,
    };
  }

  private parseQuery(raw: unknown): string {
    if (typeof raw !== 'string') throw badRequest('q is required');
    const query = raw.trim();
    if (query.length === 0) throw badRequest('q must not be empty');
    if (query.length > MAX_QUERY_LENGTH) {
      throw badRequest(`q must be at most ${MAX_QUERY_LENGTH} characters`);
    }
    return query;
  }

  private parseId(id: string): string {
    if (!UUID_PATTERN.test(id)) throw badRequest('id must be a uuid');
    return id;
  }

  private describe(error: z.ZodError): string {
    return error.issues
      .map((issue) => {
        const path = issue.path.join('.');
        return path.length === 0 ? issue.message : `${path}: ${issue.message}`;
      })
      .join('; ');
  }
}
