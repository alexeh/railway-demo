import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import {
  SEEDED_TABLES,
  applySchema,
  countRows,
  dbDir,
  truncateAll,
  wantsReset,
} from './schema-tools';

const SURVEY_END = '2026-08-15';

type Health = 'healthy' | 'stressed' | 'dead';

type SpeciesSeed = {
  scientificName: string;
  commonName: string;
  family: string;
  woodDensity: number;
  asset: string | null;
  startCm: number;
  growthCmPerYear: number;
  maxCm: number;
  dbhRatio: number;
  notes: readonly string[];
};

type OrganisationSeed = {
  name: string;
  country: string;
};

type ProjectSeed = {
  organisation: string;
  name: string;
  region: string;
  startedOn: string;
};

type FarmerSeed = {
  project: string;
  fullName: string;
  phone: string | null;
  joinedOn: string;
};

type PlotSeed = {
  project: string;
  code: string;
  areaHa: number;
  latitude: number;
  longitude: number;
  treeCount: number;
  speciesMix: readonly string[];
  plantingWindow: readonly [string, string];
};

const ORGANISATIONS: readonly OrganisationSeed[] = [
  { name: 'Mount Kenya Smallholder Trust', country: 'Kenya' },
  { name: 'Western Kenya Farm Forestry Cooperative', country: 'Kenya' },
];

const PROJECTS: readonly ProjectSeed[] = [
  {
    organisation: 'Mount Kenya Smallholder Trust',
    name: 'Karatina Coffee Shade Restoration',
    region: 'Karatina, Nyeri County',
    startedOn: '2023-09-04',
  },
  {
    organisation: 'Mount Kenya Smallholder Trust',
    name: 'Sagana Riparian Buffer',
    region: 'Mukurweini, Nyeri County',
    startedOn: '2024-02-19',
  },
  {
    organisation: 'Western Kenya Farm Forestry Cooperative',
    name: 'Hamisi Woodlot Programme',
    region: 'Hamisi, Vihiga County',
    startedOn: '2024-06-10',
  },
];

const GENERIC_NOTES: readonly string[] = [
  'Measured from the peg marked on the west side.',
  'Termite bait placed at the base on the last visit.',
  'Mulched with cut grass after the second survey.',
  'Fenced off from the grazing paddock.',
  'Second attempt on this spot, the first seedling failed.',
  'Close to the footpath, checked on every visit.',
  'GPS point retaken, the earlier reading was off.',
  'Weeded by hand, no herbicide used here.',
];

const SPECIES: readonly SpeciesSeed[] = [
  {
    scientificName: 'Grevillea robusta',
    commonName: 'Silky oak',
    family: 'Proteaceae',
    woodDensity: 600,
    asset: 'grevillea-robusta.png',
    startCm: 45,
    growthCmPerYear: 190,
    maxCm: 1200,
    dbhRatio: 11,
    notes: [
      'Boundary row along the north edge, straight stem so far.',
      'Lower branches pruned back to keep the maize row clear.',
      'Filling the gap left by the old fence line.',
    ],
  },
  {
    scientificName: 'Cordia africana',
    commonName: 'Large-leaved cordia',
    family: 'Boraginaceae',
    woodDensity: 430,
    asset: 'cordia-africana.png',
    startCm: 50,
    growthCmPerYear: 140,
    maxCm: 900,
    dbhRatio: 9,
    notes: [
      'Shade tree beside the coffee nursery beds.',
      'Leaning slightly downhill after the long rains.',
      'Left unpruned so it can spread over the drying tables.',
    ],
  },
  {
    scientificName: 'Croton megalocarpus',
    commonName: 'Croton',
    family: 'Euphorbiaceae',
    woodDensity: 620,
    asset: 'croton-megalocarpus.png',
    startCm: 40,
    growthCmPerYear: 155,
    maxCm: 950,
    dbhRatio: 9,
    notes: [
      'Windbreak on the exposed western slope.',
      'Planted late and still came through the dry spell.',
      'Seed collected from the older tree by the road.',
    ],
  },
  {
    scientificName: 'Markhamia lutea',
    commonName: 'Nile tulip',
    family: 'Bignoniaceae',
    woodDensity: 580,
    asset: 'markhamia-lutea.png',
    startCm: 40,
    growthCmPerYear: 135,
    maxCm: 850,
    dbhRatio: 9,
    notes: [
      'Intercropped with maize, into its second season.',
      'Marks the corner of the woodlot.',
      'Stem straight, no termite damage noted.',
    ],
  },
  {
    scientificName: 'Calliandra calothyrsus',
    commonName: 'Red calliandra',
    family: 'Fabaceae',
    woodDensity: 650,
    asset: 'calliandra-calothyrsus.png',
    startCm: 30,
    growthCmPerYear: 175,
    maxCm: 380,
    dbhRatio: 12,
    notes: [
      'Fodder hedge, cut back every few months for the dairy cows.',
      'Part of the contour hedgerow above the terrace.',
      'Coppiced twice already and regrowing well.',
    ],
  },
  {
    scientificName: 'Persea americana',
    commonName: 'Avocado',
    family: 'Lauraceae',
    woodDensity: 550,
    asset: 'persea-americana.png',
    startCm: 60,
    growthCmPerYear: 95,
    maxCm: 600,
    dbhRatio: 8,
    notes: [
      'Grafted Hass seedling, mulched with coffee husk.',
      'Watered twice a week through the dry months.',
      'Basin dug wide to hold the run-off.',
    ],
  },
  {
    scientificName: 'Macadamia integrifolia',
    commonName: 'Macadamia',
    family: 'Proteaceae',
    woodDensity: 900,
    asset: 'macadamia-integrifolia.png',
    startCm: 55,
    growthCmPerYear: 75,
    maxCm: 500,
    dbhRatio: 7,
    notes: [
      'Replacement for a seedling lost in the first batch.',
      'Grafted stock from the county nursery.',
      'Staked again after the wind knocked it over.',
    ],
  },
  {
    scientificName: 'Vitex keniensis',
    commonName: 'Meru oak',
    family: 'Lamiaceae',
    woodDensity: 560,
    asset: 'vitex-keniensis.png',
    startCm: 35,
    growthCmPerYear: 105,
    maxCm: 800,
    dbhRatio: 10,
    notes: [
      'Indigenous timber, set back from the footpath.',
      'Slow start but holding on the upper slope.',
      'Protected with a thorn guard against the goats.',
    ],
  },
  {
    scientificName: 'Prunus africana',
    commonName: 'Red stinkwood',
    family: 'Rosaceae',
    woodDensity: 690,
    asset: null,
    startCm: 40,
    growthCmPerYear: 100,
    maxCm: 800,
    dbhRatio: 9,
    notes: [
      'Riverbank planting, roots already binding the soil.',
      'Seedling from the Mount Kenya forest nursery.',
      'Doing better than the two beside it.',
    ],
  },
  {
    scientificName: 'Sesbania sesban',
    commonName: 'Egyptian riverhemp',
    family: 'Fabaceae',
    woodDensity: 470,
    asset: null,
    startCm: 30,
    growthCmPerYear: 250,
    maxCm: 600,
    dbhRatio: 13,
    notes: [
      'Nitrogen fixer between the young timber rows.',
      'Short-lived nurse tree, will be cut for firewood.',
      'Grew fast and already shades the seedlings behind it.',
    ],
  },
  {
    scientificName: 'Maesopsis eminii',
    commonName: 'Umbrella tree',
    family: 'Rhamnaceae',
    woodDensity: 380,
    asset: null,
    startCm: 45,
    growthCmPerYear: 215,
    maxCm: 1100,
    dbhRatio: 11,
    notes: [
      'Fastest growing tree in the woodlot block.',
      'Thinned around it to give the crown room.',
      'Planted on the wetter side of the block.',
    ],
  },
  {
    scientificName: 'Warburgia ugandensis',
    commonName: 'East African greenheart',
    family: 'Canellaceae',
    woodDensity: 700,
    asset: null,
    startCm: 35,
    growthCmPerYear: 80,
    maxCm: 700,
    dbhRatio: 9,
    notes: [
      'Bark left untouched, watched for harvesting damage.',
      'Rare around here, worth checking on every survey.',
      'Shaded by the older trees for now.',
    ],
  },
];

const FARMERS: readonly FarmerSeed[] = [
  {
    project: 'Karatina Coffee Shade Restoration',
    fullName: 'Wanjiru Kamau',
    phone: '+254712045881',
    joinedOn: '2023-09-18',
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    fullName: 'Peter Mwangi Njoroge',
    phone: '+254722318904',
    joinedOn: '2023-10-02',
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    fullName: 'Grace Wairimu Kariuki',
    phone: '+254733770126',
    joinedOn: '2023-11-14',
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    fullName: 'Samuel Kimani Ndegwa',
    phone: null,
    joinedOn: '2024-01-22',
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    fullName: 'Esther Nyambura Gitau',
    phone: '+254710664372',
    joinedOn: '2024-05-06',
  },
  {
    project: 'Sagana Riparian Buffer',
    fullName: 'Joseph Maina Wachira',
    phone: '+254701539428',
    joinedOn: '2024-03-04',
  },
  {
    project: 'Sagana Riparian Buffer',
    fullName: 'Lucy Wanjiku Muriithi',
    phone: '+254720884517',
    joinedOn: '2024-03-25',
  },
  {
    project: 'Sagana Riparian Buffer',
    fullName: 'Daniel Njogu Kagwe',
    phone: null,
    joinedOn: '2024-08-12',
  },
  {
    project: 'Hamisi Woodlot Programme',
    fullName: 'Beatrice Nafula Wekesa',
    phone: '+254715209663',
    joinedOn: '2024-06-24',
  },
  {
    project: 'Hamisi Woodlot Programme',
    fullName: 'Vincent Wanjala Simiyu',
    phone: '+254738471250',
    joinedOn: '2024-07-08',
  },
  {
    project: 'Hamisi Woodlot Programme',
    fullName: 'Alfred Amukoye Lugalia',
    phone: '+254706312845',
    joinedOn: '2024-09-30',
  },
  {
    project: 'Hamisi Woodlot Programme',
    fullName: 'Jane Kavere Injendi',
    phone: '+254729053118',
    joinedOn: '2025-01-13',
  },
];

const PLOTS: readonly PlotSeed[] = [
  {
    project: 'Karatina Coffee Shade Restoration',
    code: 'KRT-01',
    areaHa: 1.8,
    latitude: -0.4788,
    longitude: 37.1276,
    treeCount: 10,
    speciesMix: [
      'Grevillea robusta',
      'Cordia africana',
      'Persea americana',
      'Croton megalocarpus',
    ],
    plantingWindow: ['2023-09-20', '2024-04-10'],
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    code: 'KRT-02',
    areaHa: 2.4,
    latitude: -0.4835,
    longitude: 37.1319,
    treeCount: 12,
    speciesMix: [
      'Persea americana',
      'Macadamia integrifolia',
      'Grevillea robusta',
      'Calliandra calothyrsus',
      'Cordia africana',
    ],
    plantingWindow: ['2023-10-15', '2024-11-20'],
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    code: 'KRT-03',
    areaHa: 1.15,
    latitude: -0.4771,
    longitude: 37.1341,
    treeCount: 6,
    speciesMix: ['Calliandra calothyrsus', 'Croton megalocarpus', 'Grevillea robusta'],
    plantingWindow: ['2024-03-05', '2024-10-28'],
  },
  {
    project: 'Karatina Coffee Shade Restoration',
    code: 'KRT-04',
    areaHa: 3.05,
    latitude: -0.4867,
    longitude: 37.1245,
    treeCount: 14,
    speciesMix: [
      'Macadamia integrifolia',
      'Grevillea robusta',
      'Persea americana',
      'Cordia africana',
      'Croton megalocarpus',
      'Vitex keniensis',
    ],
    plantingWindow: ['2023-11-02', '2025-04-22'],
  },
  {
    project: 'Sagana Riparian Buffer',
    code: 'MKR-01',
    areaHa: 0.9,
    latitude: -0.5642,
    longitude: 37.0498,
    treeCount: 5,
    speciesMix: ['Vitex keniensis', 'Prunus africana', 'Cordia africana'],
    plantingWindow: ['2024-03-12', '2024-09-30'],
  },
  {
    project: 'Sagana Riparian Buffer',
    code: 'MKR-02',
    areaHa: 1.6,
    latitude: -0.5688,
    longitude: 37.0561,
    treeCount: 8,
    speciesMix: [
      'Prunus africana',
      'Warburgia ugandensis',
      'Markhamia lutea',
      'Sesbania sesban',
      'Vitex keniensis',
    ],
    plantingWindow: ['2024-04-08', '2025-03-18'],
  },
  {
    project: 'Hamisi Woodlot Programme',
    code: 'VHG-01',
    areaHa: 1.25,
    latitude: 0.0694,
    longitude: 34.7982,
    treeCount: 6,
    speciesMix: ['Markhamia lutea', 'Maesopsis eminii', 'Croton megalocarpus'],
    plantingWindow: ['2024-07-01', '2025-01-15'],
  },
  {
    project: 'Hamisi Woodlot Programme',
    code: 'VHG-02',
    areaHa: 2.1,
    latitude: 0.0751,
    longitude: 34.8043,
    treeCount: 11,
    speciesMix: [
      'Maesopsis eminii',
      'Markhamia lutea',
      'Calliandra calothyrsus',
      'Grevillea robusta',
      'Sesbania sesban',
    ],
    plantingWindow: ['2024-06-25', '2025-05-12'],
  },
  {
    project: 'Hamisi Woodlot Programme',
    code: 'VHG-03',
    areaHa: 0.75,
    latitude: 0.0628,
    longitude: 34.8107,
    treeCount: 4,
    speciesMix: ['Sesbania sesban', 'Calliandra calothyrsus', 'Croton megalocarpus'],
    plantingWindow: ['2024-08-14', '2025-02-27'],
  },
];

function stableUuid(key: string): string {
  const bytes = createHash('sha1').update(`railway-demo:${key}`).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

function pick<T>(items: readonly T[], index: number): T {
  const value = items[((index % items.length) + items.length) % items.length];
  if (value === undefined) {
    throw new Error('seed: tried to read from an empty list');
  }
  return value;
}

function createRandom(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  state >>>= 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MS_PER_DAY = 86_400_000;

function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  return toIso(new Date(toDate(iso).getTime() + days * MS_PER_DAY));
}

function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / MS_PER_DAY);
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function scatterInsidePlot(
  random: () => number,
  plot: PlotSeed,
): { latitude: number; longitude: number } {
  const radiusMetres = Math.sqrt((plot.areaHa * 10_000) / Math.PI) * 0.92;
  const angle = random() * Math.PI * 2;
  const distance = Math.sqrt(random()) * radiusMetres;
  const latitude = plot.latitude + (distance * Math.cos(angle)) / 111_320;
  const longitude =
    plot.longitude +
    (distance * Math.sin(angle)) / (111_320 * Math.cos((plot.latitude * Math.PI) / 180));
  return { latitude: round(latitude, 5), longitude: round(longitude, 5) };
}

type PlannedMeasurement = {
  measuredAt: string;
  heightCm: number;
  dbhMm: number | null;
  health: Health;
};

type PlannedTree = {
  id: string;
  key: string;
  plotCode: string;
  speciesName: string;
  farmerName: string | null;
  plantedAt: string;
  latitude: number;
  longitude: number;
  notes: string | null;
  measurements: PlannedMeasurement[];
};

function planMeasurements(
  random: () => number,
  species: SpeciesSeed,
  plantedAt: string,
): PlannedMeasurement[] {
  const firstVisit = addDays(plantedAt, 95 + Math.floor(random() * 45));
  const span = Math.max(daysBetween(firstVisit, SURVEY_END), 0);
  const count = span >= 800 ? 6 : span >= 620 ? 5 : span >= 440 ? 4 : 3;
  const step = count > 1 ? Math.floor(span / (count - 1)) : 0;

  const vigour = 0.78 + random() * 0.45;
  const fateRoll = random();
  const fate: 'dies' | 'struggles' | 'thrives' =
    fateRoll < 0.07 ? 'dies' : fateRoll < 0.22 ? 'struggles' : 'thrives';
  const struggleIndex = 1 + Math.floor(random() * Math.max(count - 2, 1));

  const measurements: PlannedMeasurement[] = [];
  let previousOffset = -1;
  let previousHeight = species.startCm;

  for (let index = 0; index < count; index += 1) {
    const jitter = index === 0 || index === count - 1 ? 0 : Math.floor(random() * 21) - 10;
    let offset = Math.min(Math.max(index * step + jitter, 0), span);
    if (offset <= previousOffset) {
      offset = previousOffset + 1;
    }
    previousOffset = offset;

    const measuredAt = addDays(firstVisit, offset);
    const ageYears = daysBetween(plantedAt, measuredAt) / 365.25;

    let health: Health = 'healthy';
    if (fate === 'dies' && index === count - 1) {
      health = 'dead';
    } else if (fate === 'dies' && index === count - 2) {
      health = 'stressed';
    } else if (fate === 'struggles' && index === struggleIndex) {
      health = 'stressed';
    }

    let heightCm: number;
    if (health === 'dead') {
      heightCm = previousHeight;
    } else {
      const penalty = health === 'stressed' ? 0.82 : 1;
      const modelled =
        species.startCm + species.growthCmPerYear * vigour * penalty * Math.max(ageYears, 0);
      const noise = 1 + (random() - 0.5) * 0.06;
      heightCm = Math.round(Math.min(modelled * noise, species.maxCm));
      heightCm = Math.max(heightCm, previousHeight + (index === 0 ? 0 : 2));
    }

    previousHeight = heightCm;
    const dbhMm = heightCm < 130 ? null : Math.max(6, Math.round(heightCm / species.dbhRatio));
    measurements.push({ measuredAt, heightCm, dbhMm, health });
  }

  return measurements;
}

function planTrees(): PlannedTree[] {
  const speciesByName = new Map(SPECIES.map((entry) => [entry.scientificName, entry]));
  const trees: PlannedTree[] = [];
  let globalIndex = 0;

  for (const plot of PLOTS) {
    const farmers = FARMERS.filter((farmer) => farmer.project === plot.project);
    const windowStart = plot.plantingWindow[0];
    const windowDays = daysBetween(windowStart, plot.plantingWindow[1]);

    for (let index = 0; index < plot.treeCount; index += 1) {
      const random = createRandom(`${plot.code}:${index}`);
      const speciesName = pick(plot.speciesMix, index);
      const species = speciesByName.get(speciesName);
      if (!species) {
        throw new Error(`seed: plot ${plot.code} references unknown species ${speciesName}`);
      }

      const progress = plot.treeCount > 1 ? index / (plot.treeCount - 1) : 0;
      const jitter = Math.floor(random() * 13) - 6;
      const plantedOffset = Math.min(
        Math.max(Math.round(progress * windowDays) + jitter, 0),
        windowDays,
      );
      const plantedAt = addDays(windowStart, plantedOffset);
      const point = scatterInsidePlot(random, plot);

      const farmerRoll = random();
      const farmerName =
        farmers.length === 0 || farmerRoll < 0.04
          ? null
          : pick(farmers, index + Math.floor(farmerRoll * farmers.length)).fullName;

      const noteRoll = random();
      const notes =
        noteRoll < 0.05
          ? null
          : noteRoll < 0.72
            ? pick(species.notes, index)
            : pick(GENERIC_NOTES, globalIndex);

      const key = `${plot.code}:${index}`;
      trees.push({
        id: stableUuid(`tree:${key}`),
        key,
        plotCode: plot.code,
        speciesName,
        farmerName,
        plantedAt,
        latitude: point.latitude,
        longitude: point.longitude,
        notes,
        measurements: planMeasurements(random, species, plantedAt),
      });

      globalIndex += 1;
    }
  }

  return trees;
}

type PlannedPhoto = {
  treeId: string;
  storageKey: string;
  asset: string;
  bytes: number;
};

function planPhotos(trees: readonly PlannedTree[]): PlannedPhoto[] {
  const assetBySpecies = new Map(SPECIES.map((entry) => [entry.scientificName, entry.asset]));
  const photos: PlannedPhoto[] = [];

  for (const plot of PLOTS) {
    const shot = trees
      .filter((tree) => tree.plotCode === plot.code && assetBySpecies.get(tree.speciesName))
      .filter((_, index) => index === 0 || index === 4);

    for (const tree of shot) {
      const asset = assetBySpecies.get(tree.speciesName);
      if (!asset) {
        continue;
      }

      const file = join(dbDir(), 'assets', asset);
      if (!existsSync(file)) {
        throw new Error(`seed: asset not found at ${file}`);
      }

      const sequence = String(photos.length + 1).padStart(2, '0');
      photos.push({
        treeId: tree.id,
        storageKey: `trees/${plot.code}/${sequence}-${asset}`,
        asset,
        bytes: statSync(file).size,
      });
    }
  }

  return photos;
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

async function uploadPhotos(photos: readonly PlannedPhoto[]): Promise<void> {
  const config = bucketConfig();
  if (!config) {
    console.log(
      `seed: BUCKET_* variables are not set, skipping ${photos.length} uploads`,
      '(the tree_photos rows are still inserted)',
    );
    return;
  }

  const s3 = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  try {
    for (const photo of photos) {
      await s3.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: photo.storageKey,
          Body: readFileSync(join(dbDir(), 'assets', photo.asset)),
          ContentType: 'image/png',
        }),
      );
    }
  } finally {
    s3.destroy();
  }

  console.log(`seed: uploaded ${photos.length} photos to ${config.bucket}`);
}

async function insertRows(
  client: Client,
  table: string,
  columns: readonly string[],
  rows: readonly unknown[][],
): Promise<void> {
  if (rows.length === 0) {
    return;
  }

  const chunkSize = Math.max(1, Math.floor(60_000 / columns.length));
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const values: unknown[] = [];
    const tuples = chunk.map((row) => {
      const placeholders = row.map((value) => {
        values.push(value);
        return `$${values.length}`;
      });
      return `(${placeholders.join(', ')})`;
    });
    await client.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`,
      values,
    );
  }
}

function printCounts(counts: readonly { relation: string; rows: number }[]): void {
  const relationWidth = Math.max(...counts.map((entry) => entry.relation.length), 'table'.length);
  const rowsWidth = Math.max(...counts.map((entry) => String(entry.rows).length), 'rows'.length);

  console.log('');
  console.log(`  ${'table'.padEnd(relationWidth)}  ${'rows'.padStart(rowsWidth)}`);
  console.log(`  ${'-'.repeat(relationWidth)}  ${'-'.repeat(rowsWidth)}`);
  for (const entry of counts) {
    console.log(
      `  ${entry.relation.padEnd(relationWidth)}  ${String(entry.rows).padStart(rowsWidth)}`,
    );
  }
  console.log('');
}

async function seed(): Promise<void> {
  const args = process.argv.slice(2);
  const reset = wantsReset(args);
  const dryRun = args.includes('--dry-run');

  const trees = planTrees();
  const photos = planPhotos(trees);
  const measurementCount = trees.reduce((total, tree) => total + tree.measurements.length, 0);

  if (dryRun) {
    console.log('seed: dry run, nothing was written');
    printCounts([
      { relation: 'organisations', rows: ORGANISATIONS.length },
      { relation: 'projects', rows: PROJECTS.length },
      { relation: 'species', rows: SPECIES.length },
      { relation: 'farmers', rows: FARMERS.length },
      { relation: 'plots', rows: PLOTS.length },
      { relation: 'trees', rows: trees.length },
      { relation: 'measurements', rows: measurementCount },
      { relation: 'tree_photos', rows: photos.length },
    ]);
    return;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const organisationIds = new Map(
    ORGANISATIONS.map((entry) => [entry.name, stableUuid(`organisation:${entry.name}`)]),
  );
  const projectIds = new Map(
    PROJECTS.map((entry) => [entry.name, stableUuid(`project:${entry.name}`)]),
  );
  const speciesIds = new Map(
    SPECIES.map((entry) => [entry.scientificName, stableUuid(`species:${entry.scientificName}`)]),
  );
  const farmerIds = new Map(
    FARMERS.map((entry) => [entry.fullName, stableUuid(`farmer:${entry.fullName}`)]),
  );
  const plotIds = new Map(PLOTS.map((entry) => [entry.code, stableUuid(`plot:${entry.code}`)]));

  function required<T>(map: Map<string, T>, key: string, what: string): T {
    const value = map.get(key);
    if (value === undefined) {
      throw new Error(`seed: unknown ${what} "${key}"`);
    }
    return value;
  }

  const client = new Client({ connectionString });
  console.log(`seed: connecting to the database${reset ? ' (reset requested)' : ''}`);
  await client.connect();

  try {
    await applySchema(client, reset);
    await uploadPhotos(photos);

    await client.query('BEGIN');
    await truncateAll(client);

    await insertRows(
      client,
      'organisations',
      ['id', 'name', 'country'],
      ORGANISATIONS.map((entry) => [
        required(organisationIds, entry.name, 'organisation'),
        entry.name,
        entry.country,
      ]),
    );

    await insertRows(
      client,
      'projects',
      ['id', 'organisation_id', 'name', 'region', 'started_on'],
      PROJECTS.map((entry) => [
        required(projectIds, entry.name, 'project'),
        required(organisationIds, entry.organisation, 'organisation'),
        entry.name,
        entry.region,
        entry.startedOn,
      ]),
    );

    await insertRows(
      client,
      'species',
      ['id', 'scientific_name', 'common_name', 'family', 'wood_density_kg_m3'],
      SPECIES.map((entry) => [
        required(speciesIds, entry.scientificName, 'species'),
        entry.scientificName,
        entry.commonName,
        entry.family,
        entry.woodDensity,
      ]),
    );

    await insertRows(
      client,
      'farmers',
      ['id', 'project_id', 'full_name', 'phone', 'joined_on'],
      FARMERS.map((entry) => [
        required(farmerIds, entry.fullName, 'farmer'),
        required(projectIds, entry.project, 'project'),
        entry.fullName,
        entry.phone,
        entry.joinedOn,
      ]),
    );

    await insertRows(
      client,
      'plots',
      ['id', 'project_id', 'code', 'area_ha', 'latitude', 'longitude'],
      PLOTS.map((entry) => [
        required(plotIds, entry.code, 'plot'),
        required(projectIds, entry.project, 'project'),
        entry.code,
        entry.areaHa,
        entry.latitude,
        entry.longitude,
      ]),
    );

    await insertRows(
      client,
      'trees',
      ['id', 'plot_id', 'species_id', 'farmer_id', 'planted_at', 'latitude', 'longitude', 'notes'],
      trees.map((tree) => [
        tree.id,
        required(plotIds, tree.plotCode, 'plot'),
        required(speciesIds, tree.speciesName, 'species'),
        tree.farmerName === null ? null : required(farmerIds, tree.farmerName, 'farmer'),
        tree.plantedAt,
        tree.latitude,
        tree.longitude,
        tree.notes,
      ]),
    );

    const measurementRows = trees.flatMap((tree) =>
      tree.measurements.map((measurement) => [
        stableUuid(`measurement:${tree.key}:${measurement.measuredAt}`),
        tree.id,
        measurement.measuredAt,
        measurement.heightCm,
        measurement.dbhMm,
        measurement.health,
      ]),
    );

    await insertRows(
      client,
      'measurements',
      ['id', 'tree_id', 'measured_at', 'height_cm', 'dbh_mm', 'health'],
      measurementRows,
    );

    await insertRows(
      client,
      'tree_photos',
      ['id', 'tree_id', 'storage_key', 'content_type', 'bytes'],
      photos.map((photo) => [
        stableUuid(`photo:${photo.storageKey}`),
        photo.treeId,
        photo.storageKey,
        'image/png',
        photo.bytes,
      ]),
    );

    await client.query('COMMIT');

    const counts: { relation: string; rows: number }[] = [];
    for (const table of SEEDED_TABLES) {
      counts.push({ relation: table, rows: await countRows(client, table) });
    }
    counts.push({
      relation: 'tree_overview (view)',
      rows: await countRows(client, 'tree_overview'),
    });

    console.log('seed: done');
    printCounts(counts);
  } catch (error: unknown) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

seed().catch((error: unknown) => {
  console.error('seed: failed');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
