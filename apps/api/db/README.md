# Database

`schema.sql` is the whole data model: eight tables (`organisations`, `projects`, `species`,
`farmers`, `plots`, `trees`, `measurements`, `tree_photos`) and a `tree_overview` view that
flattens a tree together with its plot, project, organisation, farmer, latest measurement and
latest photo.

## Commands

`npm run migrate` applies `schema.sql`. Everything is `CREATE ... IF NOT EXISTS`, so re-running it
is safe.

`npm run seed` applies the schema, uploads the images in `assets/` to the bucket, then replaces the
sample data. It truncates all eight tables in one statement
(`TRUNCATE ... RESTART IDENTITY CASCADE`, which the foreign keys require) and inserts a fresh set
inside a transaction, so running it twice never duplicates rows and never leaves the database
half-populated. It prints a table of row counts when it finishes.

`npm run seed -- --dry-run` builds the same data in memory and prints the row counts without
touching the database or the bucket.

## Replacing an older schema

`CREATE TABLE IF NOT EXISTS` will not upgrade a database that still holds an earlier version of a
table. To start clean, drop everything first:

```
npm run reset          # drops all tables and the view, then applies schema.sql
npm run seed           # repopulates
```

`--reset` also works on the seed directly, which does both in one go:

```
npm run seed -- --reset
```

## Environment

Both commands need `DATABASE_URL`.

The seed also uses `BUCKET_NAME`, `BUCKET_ENDPOINT`, `BUCKET_REGION`, `BUCKET_ACCESS_KEY_ID` and
`BUCKET_SECRET_ACCESS_KEY`. If any of them is missing it says so, skips the uploads and still
inserts the `tree_photos` rows, so the database stays complete.

## The sample data

Two organisations running three projects: coffee shade and riparian planting around Karatina and
Mukurweini in Nyeri County, and a woodlot programme in Hamisi, Vihiga County. Twelve species with
real families and wood densities, twelve farmers, nine plots, and seventy-six trees scattered
inside their plot boundaries. Each tree carries three to six chronological measurements with
height and diameter growing over time; a few trees turn stressed and three die. Fourteen trees
have a photo.

Everything is generated from a fixed seed and the ids are derived from the row's own name, so
re-seeding produces byte-for-byte the same rows and the same UUIDs. Links into the data keep
working across a reset.
