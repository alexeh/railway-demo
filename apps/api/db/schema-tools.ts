import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Client } from 'pg';

export const SEEDED_TABLES = [
  'organisations',
  'projects',
  'species',
  'farmers',
  'plots',
  'trees',
  'measurements',
  'tree_photos',
] as const;

const DROP_SQL = `
DROP VIEW IF EXISTS tree_overview CASCADE;
DROP TABLE IF EXISTS tree_photos CASCADE;
DROP TABLE IF EXISTS measurements CASCADE;
DROP TABLE IF EXISTS trees CASCADE;
DROP TABLE IF EXISTS plots CASCADE;
DROP TABLE IF EXISTS farmers CASCADE;
DROP TABLE IF EXISTS species CASCADE;
DROP TABLE IF EXISTS projects CASCADE;
DROP TABLE IF EXISTS organisations CASCADE;
`;

export function dbDir(): string {
  return dirname(process.argv[1] ?? '');
}

export function readSchema(): string {
  const path = join(dbDir(), 'schema.sql');
  if (!existsSync(path)) {
    throw new Error(`schema.sql not found at ${path}`);
  }
  return readFileSync(path, 'utf8');
}

export function wantsReset(argv: readonly string[]): boolean {
  return argv.includes('--reset');
}

export async function applySchema(client: Client, reset: boolean): Promise<void> {
  if (reset) {
    await client.query(DROP_SQL);
    console.log('schema: dropped every table and the tree_overview view');
  }
  await client.query(readSchema());
  console.log('schema: applied schema.sql');
}

export async function truncateAll(client: Client): Promise<void> {
  await client.query(`TRUNCATE TABLE ${SEEDED_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
}

export async function countRows(client: Client, relation: string): Promise<number> {
  const result = await client.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM ${relation}`,
  );
  return Number(result.rows[0]?.count ?? '0');
}
