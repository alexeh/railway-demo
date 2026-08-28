CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS trees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  species text NOT NULL,
  planted_at date NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  notes text,
  photo_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS trees_planted_at_idx ON trees (planted_at DESC);

CREATE INDEX IF NOT EXISTS trees_species_idx ON trees (species);
