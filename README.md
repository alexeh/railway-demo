# railway-demo

A tree registry: a list of planted trees, each with a photo. It exists to be a
small but complete stack — a frontend, an API, a database, a cache and object
storage — so that a Railway pull request preview environment has something real
to copy.

Built as the live demo for a talk about preview environments. `DEMO.md` is the
runbook for giving that talk.

## The stack

Five things run on Railway, in one project:

- **web** — Next.js frontend (`apps/web`). Lists the trees, adds one, uploads a
  photo, and shows which environment it is talking to.
- **api** — NestJS API (`apps/api`). Owns all the reads and writes. Applies the
  database schema on boot, so any fresh environment works without a migration
  step.
- **Postgres** — the data model, eight related tables. Proves the preview
  environment gets its own database, not a copy of yours. Because it is
  Railway's Postgres service, you can browse the tables and rows in the
  dashboard's Data tab without a client.
- **Redis** — caches the tree list for 30 seconds. Proves the cache is real: the
  API tells you whether a response was a hit or a miss, and how long it took.
- **assets** — an S3-compatible storage bucket for the photos. Proves the
  preview environment gets its own bucket too, so a photo uploaded in a pull
  request never lands in production.

`api` reads every credential through a Railway reference variable, so nothing is
copied by hand and each environment resolves to its own database, cache and
bucket. See the variables section below.

## The data model

Eight tables, related the way a real registry would be:

```
organisations ──< projects ──┬──< plots ──< trees >── species
                             └──< farmers ─┘   │
                                               ├──< measurements
                                               └──< tree_photos
```

A tree stands in a plot, belongs to a species, and is usually tended by a
farmer. Each tree accumulates measurements over time — height, diameter, and a
health reading — and any number of photos, each one an object in the bucket.

A `tree_overview` view does the joins the API needs, so the read path is one
select rather than five.

The seed fills all of it: two organisations, three projects, nine plots, twelve
species, twelve farmers, seventy-six trees, three hundred and fifty
measurements. Every tree sits inside its plot's real radius, so the coordinates
agree if someone checks.

## API

No prefix, JSON everywhere.

| Method | Path                | What it does                                          |
| ------ | ------------------- | ----------------------------------------------------- |
| GET    | `/health`           | whether the db, cache and bucket are reachable        |
| GET    | `/trees`            | the tree list, plus `cached` and `ms`                 |
| POST   | `/trees`            | add a tree, clears the cache                          |
| POST   | `/trees/:id/photo`  | upload a photo (multipart field `file`)               |
| GET    | `/trees/:id/photo`  | redirect to a presigned URL, valid 15 minutes        |
| GET    | `/stats`            | row counts for every table, and the environment name  |
| GET    | `/model`            | the live schema: tables, row counts and foreign keys  |

## Running it locally

The two apps are independent — separate dependencies, separate lockfiles, no
workspace tooling. Run each in its own terminal.

You need Node 24, a Postgres and a Redis. The quickest way to the last two:

```bash
docker run -d --name railway-demo-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=railway_demo postgres:18
docker run -d --name railway-demo-redis -p 6379:6379 redis:8
```

### api

```bash
cd apps/api
npm install
npm run dev
```

It listens on `PORT`, defaulting to 3001. With no environment variables set it
falls back to `postgresql://postgres:postgres@localhost:5432/railway_demo` and
`redis://localhost:6379`, which is what the Docker commands above give you.

What it reads:

| Variable                   | Needed for                          |
| -------------------------- | ----------------------------------- |
| `DATABASE_URL`             | the trees                           |
| `REDIS_URL`                | the cache                           |
| `BUCKET_NAME`              | photos                              |
| `BUCKET_ENDPOINT`          | photos                              |
| `BUCKET_REGION`            | photos                              |
| `BUCKET_ACCESS_KEY_ID`     | photos                              |
| `BUCKET_SECRET_ACCESS_KEY` | photos                              |
| `CORS_ORIGIN`              | allowing a deployed frontend in     |
| `PORT`                     | the listen port                     |

Without the bucket variables the API still runs; photo upload and download are
switched off and `/health` reports `bucket: false`. `localhost:3000` is always
allowed as an origin, so you don't need `CORS_ORIGIN` locally.

To seed twelve sample trees with photos:

```bash
npm run seed
```

That needs `DATABASE_URL`, and the bucket variables if you want the photos.

To seed a deployed environment instead, borrow its variables and swap the
database URL for the public one — the internal `.railway.internal` host is not
reachable from a laptop:

```bash
cd apps/api
railway run --service api --environment production \
  sh -c 'DATABASE_URL=$DATABASE_PUBLIC_URL npm run seed'
```

`npm run migrate` applies the schema on its own, but you rarely need it — the API
does the same thing when it starts.

### web

```bash
cd apps/web
npm install
cp .env.example .env.local
npm run dev
```

It listens on `PORT`, defaulting to 3000, and needs one variable:

| Variable              | Needed for                              |
| --------------------- | --------------------------------------- |
| `NEXT_PUBLIC_API_URL` | where to find the API                   |

`.env.example` already points it at `http://localhost:3001`.

## Deploying

Everything is already provisioned in the Railway project `railway-demo`. Both
app services deploy from this repo's `main` branch, `api` from `apps/api` and
`web` from `apps/web`, and pull request environments are enabled, so opening a PR
spins up a full second copy of all five services.

The variables on Railway are all references, never pasted values:

`api`

```
DATABASE_URL             = ${{Postgres.DATABASE_URL}}
REDIS_URL                = ${{Redis.REDIS_URL}}
BUCKET_NAME              = ${{assets.BUCKET}}
BUCKET_ENDPOINT          = ${{assets.ENDPOINT}}
BUCKET_REGION            = ${{assets.REGION}}
BUCKET_ACCESS_KEY_ID     = ${{assets.ACCESS_KEY_ID}}
BUCKET_SECRET_ACCESS_KEY = ${{assets.SECRET_ACCESS_KEY}}
CORS_ORIGIN              = https://${{web.RAILWAY_PUBLIC_DOMAIN}}
DATABASE_PUBLIC_URL      = ${{Postgres.DATABASE_PUBLIC_URL}}
```

`DATABASE_PUBLIC_URL` is not used by the app. It is there so you can run the
seed against a deployed environment from your own machine.

`web`

```
NEXT_PUBLIC_API_URL = https://${{api.RAILWAY_PUBLIC_DOMAIN}}
```

`PORT` is injected by Railway and is not set by hand.

This is the whole trick. A reference resolves inside the environment it is read
in, so the same two lines of configuration point production at the production
database and a pull request at the pull request database. Nothing to duplicate
and nothing to remember when a new environment appears.

`NEXT_PUBLIC_API_URL` is a Next.js public variable, which means it is baked into
the frontend bundle at build time rather than read at runtime. If you change it,
redeploy `web`.

To set the project up from scratch, or to check what was done: create the two
databases and the bucket, create `api` and `web` from this repo with their root
directories set, generate a public domain for each, set the variables above, and
turn on PR environments in the project settings.
