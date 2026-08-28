import { Client } from 'pg';
import { applySchema, wantsReset } from './schema-tools';

async function migrate(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const reset = wantsReset(process.argv.slice(2));
  const client = new Client({ connectionString });
  console.log(`migrate: connecting to the database${reset ? ' (reset requested)' : ''}`);
  await client.connect();

  try {
    await applySchema(client, reset);
    console.log('migrate: done');
  } finally {
    await client.end();
  }
}

migrate().catch((error: unknown) => {
  console.error('migrate: failed');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
