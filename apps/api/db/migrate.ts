import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Client } from 'pg';

function readSchema(): string {
  const path = join(dirname(process.argv[1] ?? ''), 'schema.sql');
  if (!existsSync(path)) {
    throw new Error(`schema.sql not found at ${path}`);
  }
  return readFileSync(path, 'utf8');
}

async function migrate(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const client = new Client({ connectionString });
  console.log('migrate: connecting to the database');
  await client.connect();

  try {
    await client.query(readSchema());
    console.log('migrate: schema applied (trees table and indexes are in place)');
  } finally {
    await client.end();
  }
}

migrate().catch((error: unknown) => {
  console.error('migrate: failed');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
