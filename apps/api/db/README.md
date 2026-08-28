# Database

`npm run migrate` applies `schema.sql`. It is idempotent, so re-running it is safe.
`npm run seed` applies the schema, uploads the images in `assets/` to the bucket, then
truncates `trees` and inserts twelve sample trees — running it twice never duplicates rows.

Both need `DATABASE_URL`. The seed also uses `BUCKET_NAME`, `BUCKET_ENDPOINT`, `BUCKET_REGION`,
`BUCKET_ACCESS_KEY_ID` and `BUCKET_SECRET_ACCESS_KEY`, and skips the uploads if any is missing.
