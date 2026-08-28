import { Injectable, Logger } from '@nestjs/common';
import { Cache } from './redis';
import { Db } from './db';
import { errorMessage } from './errors';
import { environmentName } from './environment';

const COUNTED_TABLES = [
  'organisations',
  'projects',
  'species',
  'farmers',
  'plots',
  'trees',
  'measurements',
  'tree_photos',
] as const;

const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_$]*$/;

export type Stats = {
  organisations: number;
  projects: number;
  species: number;
  farmers: number;
  plots: number;
  trees: number;
  measurements: number;
  photos: number;
  cacheKeys: number;
  environment: string;
};

export type ForeignKey = {
  column: string;
  references: string;
};

export type ModelTable = {
  name: string;
  rows: number;
  foreignKeys: ForeignKey[];
};

export type Model = {
  tables: ModelTable[];
};

type CountsRow = Record<(typeof COUNTED_TABLES)[number], number>;

type TableNameRow = { table_name: string };

type ForeignKeyRow = {
  table_name: string;
  column_name: string;
  foreign_table_name: string;
  foreign_column_name: string;
};

type RowCountRow = { table_name: string; row_count: number };

const TABLE_NAMES_SQL = `
  select c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'r'
     and n.nspname = 'public'
   order by c.relname
`;

const FOREIGN_KEYS_SQL = `
  select
    cl.relname as table_name,
    att.attname as column_name,
    fcl.relname as foreign_table_name,
    fatt.attname as foreign_column_name
  from pg_constraint con
  join pg_class cl on cl.oid = con.conrelid
  join pg_namespace ns on ns.oid = cl.relnamespace
  join pg_class fcl on fcl.oid = con.confrelid
  cross join lateral generate_subscripts(con.conkey, 1) as g(i)
  join pg_attribute att
    on att.attrelid = con.conrelid and att.attnum = con.conkey[g.i]
  join pg_attribute fatt
    on fatt.attrelid = con.confrelid and fatt.attnum = con.confkey[g.i]
  where con.contype = 'f'
    and ns.nspname = 'public'
  order by cl.relname, g.i
`;

const COUNTS_SQL = `
  select
    (select count(*) from organisations)::int as organisations,
    (select count(*) from projects)::int as projects,
    (select count(*) from species)::int as species,
    (select count(*) from farmers)::int as farmers,
    (select count(*) from plots)::int as plots,
    (select count(*) from trees)::int as trees,
    (select count(*) from measurements)::int as measurements,
    (select count(*) from tree_photos)::int as tree_photos
`;

@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);

  constructor(
    private readonly db: Db,
    private readonly cache: Cache,
  ) {}

  async stats(): Promise<Stats> {
    const counts = await this.counts();
    return {
      organisations: counts.organisations,
      projects: counts.projects,
      species: counts.species,
      farmers: counts.farmers,
      plots: counts.plots,
      trees: counts.trees,
      measurements: counts.measurements,
      photos: counts.tree_photos,
      cacheKeys: await this.cache.countKeys('trees:*'),
      environment: environmentName(),
    };
  }

  async model(): Promise<Model> {
    const names = (await this.db.query<TableNameRow>(TABLE_NAMES_SQL))
      .map((row) => row.table_name)
      .filter((name) => SAFE_IDENTIFIER.test(name));

    const [foreignKeys, rowCounts] = await Promise.all([
      this.db.query<ForeignKeyRow>(FOREIGN_KEYS_SQL),
      this.rowCounts(names),
    ]);

    return {
      tables: names.map((name) => ({
        name,
        rows: rowCounts.get(name) ?? 0,
        foreignKeys: foreignKeys
          .filter((fk) => fk.table_name === name)
          .map((fk) => ({
            column: fk.column_name,
            references: `${fk.foreign_table_name}.${fk.foreign_column_name}`,
          })),
      })),
    };
  }

  private async rowCounts(names: string[]): Promise<Map<string, number>> {
    if (names.length === 0) return new Map();

    const sql = names
      .map(
        (name) =>
          `select '${name.replace(/'/g, "''")}'::text as table_name,` +
          ` count(*)::int as row_count from "${name.replace(/"/g, '""')}"`,
      )
      .join(' union all ');

    const rows = await this.db.query<RowCountRow>(sql);
    return new Map(rows.map((row) => [row.table_name, Number(row.row_count)]));
  }

  private async counts(): Promise<CountsRow> {
    const empty = Object.fromEntries(
      COUNTED_TABLES.map((table) => [table, 0]),
    ) as CountsRow;

    try {
      const rows = await this.db.query<CountsRow>(COUNTS_SQL);
      return rows[0] ?? empty;
    } catch (error) {
      this.logger.warn(`could not count rows: ${errorMessage(error)}`);
      return empty;
    }
  }
}
