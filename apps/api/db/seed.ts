import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Client } from 'pg';

type SeedTree = {
  species: string;
  plantedAt: string;
  latitude: number;
  longitude: number;
  notes: string;
  asset: string;
};

const TREES: SeedTree[] = [
  {
    species: 'Grevillea robusta',
    plantedAt: '2023-10-24',
    latitude: -0.4788,
    longitude: 37.1276,
    notes: 'Boundary row along the north edge of the plot.',
    asset: 'grevillea-robusta.png',
  },
  {
    species: 'Cordia africana',
    plantedAt: '2023-11-07',
    latitude: -0.4802,
    longitude: 37.1319,
    notes: 'Shade tree next to the coffee nursery beds.',
    asset: 'cordia-africana.png',
  },
  {
    species: 'Persea americana',
    plantedAt: '2024-03-19',
    latitude: -0.4835,
    longitude: 37.1298,
    notes: 'Grafted Hass seedling, mulched with coffee husk.',
    asset: 'persea-americana.png',
  },
  {
    species: 'Croton megalocarpus',
    plantedAt: '2024-04-02',
    latitude: -0.4771,
    longitude: 37.1341,
    notes: 'Windbreak on the exposed western slope.',
    asset: 'croton-megalocarpus.png',
  },
  {
    species: 'Markhamia lutea',
    plantedAt: '2024-04-28',
    latitude: -0.4849,
    longitude: 37.1263,
    notes: 'Intercropped with maize, doing well in its second season.',
    asset: 'markhamia-lutea.png',
  },
  {
    species: 'Calliandra calothyrsus',
    plantedAt: '2024-11-12',
    latitude: -0.4813,
    longitude: 37.1352,
    notes: 'Fodder hedge cut back every few months for the dairy cows.',
    asset: 'calliandra-calothyrsus.png',
  },
  {
    species: 'Macadamia integrifolia',
    plantedAt: '2025-03-08',
    latitude: -0.4867,
    longitude: 37.131,
    notes: 'Replacement for a seedling lost in the first batch.',
    asset: 'macadamia-integrifolia.png',
  },
  {
    species: 'Grevillea robusta',
    plantedAt: '2025-04-15',
    latitude: -0.4795,
    longitude: 37.1367,
    notes: 'Same boundary row, filling the gap left by the old fence post.',
    asset: 'grevillea-robusta.png',
  },
  {
    species: 'Vitex keniensis',
    plantedAt: '2025-05-03',
    latitude: -0.4756,
    longitude: 37.1292,
    notes: 'Indigenous timber, set back from the footpath.',
    asset: 'vitex-keniensis.png',
  },
  {
    species: 'Persea americana',
    plantedAt: '2025-10-29',
    latitude: -0.4828,
    longitude: 37.1245,
    notes: 'Went in with the short rains, watered twice a week since.',
    asset: 'persea-americana.png',
  },
  {
    species: 'Cordia africana',
    plantedAt: '2026-03-24',
    latitude: -0.4881,
    longitude: 37.1338,
    notes: 'Lower terrace, close enough to the seasonal stream to stay green.',
    asset: 'cordia-africana.png',
  },
  {
    species: 'Croton megalocarpus',
    plantedAt: '2026-06-11',
    latitude: -0.4744,
    longitude: 37.1325,
    notes: 'Planted late and still came through the dry spell.',
    asset: 'croton-megalocarpus.png',
  },
];

const dbDir = dirname(process.argv[1] ?? '');

function readSchema(): string {
  const path = join(dbDir, 'schema.sql');
  if (!existsSync(path)) {
    throw new Error(`schema.sql not found at ${path}`);
  }
  return readFileSync(path, 'utf8');
}

function photoKey(index: number, asset: string): string {
  return `trees/seed/${String(index + 1).padStart(2, '0')}-${asset}`;
}

function bucketConfig() {
  const bucket = process.env.BUCKET_NAME;
  const endpoint = process.env.BUCKET_ENDPOINT;
  const region = process.env.BUCKET_REGION;
  const accessKeyId = process.env.BUCKET_ACCESS_KEY_ID;
  const secretAccessKey = process.env.BUCKET_SECRET_ACCESS_KEY;

  if (!bucket || !endpoint || !region || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return { bucket, endpoint, region, accessKeyId, secretAccessKey };
}

async function uploadPhotos(): Promise<Map<number, string>> {
  const keys = new Map<number, string>();
  const config = bucketConfig();

  if (!config) {
    console.log('seed: bucket variables not set, skipping photo uploads');
    return keys;
  }

  const s3 = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  for (const [index, tree] of TREES.entries()) {
    const file = join(dbDir, 'assets', tree.asset);
    if (!existsSync(file)) {
      throw new Error(`asset not found at ${file}`);
    }

    const key = photoKey(index, tree.asset);
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: readFileSync(file),
        ContentType: 'image/png',
      }),
    );
    keys.set(index, key);
  }

  s3.destroy();
  console.log(`seed: uploaded ${keys.size} photos to ${config.bucket}`);
  return keys;
}

async function seed(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const client = new Client({ connectionString });
  console.log('seed: connecting to the database');
  await client.connect();

  try {
    await client.query(readSchema());
    console.log('seed: schema applied');

    const keys = await uploadPhotos();

    await client.query('TRUNCATE TABLE trees');

    for (const [index, tree] of TREES.entries()) {
      await client.query(
        `INSERT INTO trees (species, planted_at, latitude, longitude, notes, photo_key)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          tree.species,
          tree.plantedAt,
          tree.latitude,
          tree.longitude,
          tree.notes,
          keys.get(index) ?? null,
        ],
      );
    }

    console.log(`seed: inserted ${TREES.length} trees`);
  } finally {
    await client.end();
  }
}

seed().catch((error: unknown) => {
  console.error('seed: failed');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
