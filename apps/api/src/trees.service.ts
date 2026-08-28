import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { z } from 'zod';
import { Cache } from './redis';
import { Db } from './db';
import { Storage } from './storage';
import { badRequest, notFound } from './errors';
import { environmentName } from './environment';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CACHE_KEY = 'trees:all';
export const CACHE_TTL_SECONDS = 30;

export const CreateTreeSchema = z.object({
  species: z.string().trim().min(1).max(200),
  plantedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'plantedAt must be a YYYY-MM-DD date'),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  notes: z.string().trim().max(2000).nullish(),
});

export type CreateTreeInput = z.infer<typeof CreateTreeSchema>;

export type Tree = {
  id: string;
  species: string;
  plantedAt: string;
  latitude: number;
  longitude: number;
  notes: string | null;
  photoKey: string | null;
  photoUrl: string | null;
  createdAt: string;
};

type TreeRow = {
  id: string;
  species: string;
  planted_at: string;
  latitude: number;
  longitude: number;
  notes: string | null;
  photo_key: string | null;
  created_at: string;
};

const TREE_COLUMNS = `
  id::text as id,
  species,
  to_char(planted_at, 'YYYY-MM-DD') as planted_at,
  latitude::float8 as latitude,
  longitude::float8 as longitude,
  notes,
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

  async list(
    baseUrl: string,
  ): Promise<{ trees: Tree[]; cached: boolean; ms: number }> {
    const startedAt = Date.now();

    const hit = await this.cache.get<TreeRow[]>(CACHE_KEY);
    if (hit !== null) {
      return {
        trees: hit.map((row) => this.toTree(row, baseUrl)),
        cached: true,
        ms: Date.now() - startedAt,
      };
    }

    const rows = await this.db.query<TreeRow>(
      `select ${TREE_COLUMNS} from trees order by created_at desc, id desc`,
    );
    await this.cache.set(CACHE_KEY, rows, CACHE_TTL_SECONDS);

    return {
      trees: rows.map((row) => this.toTree(row, baseUrl)),
      cached: false,
      ms: Date.now() - startedAt,
    };
  }

  async create(body: unknown, baseUrl: string): Promise<Tree> {
    const parsed = CreateTreeSchema.safeParse(body);
    if (!parsed.success) throw badRequest(this.describe(parsed.error));

    const input: CreateTreeInput = parsed.data;
    const rows = await this.db.query<TreeRow>(
      `with inserted as (
         insert into trees (species, planted_at, latitude, longitude, notes)
         values ($1, $2::date, $3, $4, $5)
         returning *
       )
       select ${TREE_COLUMNS} from inserted`,
      [
        input.species,
        input.plantedAt,
        input.latitude,
        input.longitude,
        input.notes ?? null,
      ],
    );

    const row = rows[0];
    if (row === undefined) throw badRequest('the tree could not be created');

    await this.cache.del(CACHE_KEY);
    return this.toTree(row, baseUrl);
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

    const rows = await this.db.query<TreeRow>(
      `with updated as (
         update trees set photo_key = $2 where id = $1 returning *
       )
       select ${TREE_COLUMNS} from updated`,
      [treeId, key],
    );

    const row = rows[0];
    if (row === undefined) throw notFound('tree not found');

    await this.cache.del(CACHE_KEY);
    return this.toTree(row, baseUrl);
  }

  async photoUrl(id: string): Promise<string> {
    const treeId = this.parseId(id);
    const rows = await this.db.query<{ photo_key: string | null }>(
      'select photo_key from trees where id = $1',
      [treeId],
    );

    const row = rows[0];
    if (row === undefined) throw notFound('tree not found');
    if (row.photo_key === null) throw notFound('this tree has no photo');

    return this.storage.presignedUrl(row.photo_key);
  }

  async stats(): Promise<{
    trees: number;
    photos: number;
    cacheKeys: number;
    environment: string;
  }> {
    const counts = await this.counts();
    return {
      trees: counts.trees,
      photos: counts.photos,
      cacheKeys: await this.cache.countKeys('trees:*'),
      environment: environmentName(),
    };
  }

  private async counts(): Promise<{ trees: number; photos: number }> {
    try {
      const rows = await this.db.query<{ trees: number; photos: number }>(
        'select count(*)::int as trees, count(photo_key)::int as photos from trees',
      );
      return rows[0] ?? { trees: 0, photos: 0 };
    } catch {
      return { trees: 0, photos: 0 };
    }
  }

  private toTree(row: TreeRow, baseUrl: string): Tree {
    return {
      id: row.id,
      species: row.species,
      plantedAt: row.planted_at,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      notes: row.notes,
      photoKey: row.photo_key,
      photoUrl:
        row.photo_key === null ? null : `${baseUrl}/trees/${row.id}/photo`,
      createdAt: row.created_at,
    };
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
