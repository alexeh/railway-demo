CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  country text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  name text NOT NULL,
  region text NOT NULL,
  started_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, name)
);

CREATE TABLE IF NOT EXISTS species (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scientific_name text NOT NULL UNIQUE,
  common_name text NOT NULL,
  family text NOT NULL,
  wood_density_kg_m3 integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS farmers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text,
  joined_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  area_ha numeric(6, 2) NOT NULL CHECK (area_ha > 0),
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plot_id uuid NOT NULL REFERENCES plots (id) ON DELETE CASCADE,
  species_id uuid NOT NULL REFERENCES species (id) ON DELETE RESTRICT,
  farmer_id uuid REFERENCES farmers (id) ON DELETE SET NULL,
  planted_at date NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id uuid NOT NULL REFERENCES trees (id) ON DELETE CASCADE,
  measured_at date NOT NULL,
  height_cm integer NOT NULL CHECK (height_cm > 0),
  dbh_mm integer CHECK (dbh_mm > 0),
  health text NOT NULL CHECK (health IN ('healthy', 'stressed', 'dead')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tree_id, measured_at)
);

CREATE TABLE IF NOT EXISTS tree_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tree_id uuid NOT NULL REFERENCES trees (id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  content_type text NOT NULL,
  bytes integer NOT NULL CHECK (bytes >= 0),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nurseries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  region text NOT NULL,
  capacity_seedlings integer NOT NULL CHECK (capacity_seedlings > 0),
  established_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO nurseries (code, name, region, capacity_seedlings, established_on) VALUES
  ('NUR-KRT-01', 'Karatina Central Nursery', 'Karatina, Nyeri County', 120000, '2021-03-15'),
  ('NUR-MKR-01', 'Mukurweini Riverside Nursery', 'Mukurweini, Nyeri County', 45000, '2022-06-01'),
  ('NUR-HMS-01', 'Hamisi Community Nursery', 'Hamisi, Vihiga County', 80000, '2020-11-20'),
  ('NUR-HMS-02', 'Shamakhokho Seedling Bank', 'Hamisi, Vihiga County', 30000, '2023-02-08'),
  ('NUR-NRB-01', 'Nairobi Research Nursery', 'Nairobi', 15000, '2019-09-30')
ON CONFLICT (code) DO NOTHING;

CREATE INDEX IF NOT EXISTS projects_organisation_id_idx ON projects (organisation_id);
CREATE INDEX IF NOT EXISTS farmers_project_id_idx ON farmers (project_id);
CREATE INDEX IF NOT EXISTS plots_project_id_idx ON plots (project_id);
CREATE INDEX IF NOT EXISTS trees_plot_id_idx ON trees (plot_id);
CREATE INDEX IF NOT EXISTS trees_species_id_idx ON trees (species_id);
CREATE INDEX IF NOT EXISTS trees_farmer_id_idx ON trees (farmer_id);
CREATE INDEX IF NOT EXISTS trees_planted_at_idx ON trees (planted_at DESC);
CREATE INDEX IF NOT EXISTS measurements_tree_id_idx ON measurements (tree_id);
CREATE INDEX IF NOT EXISTS measurements_measured_at_idx ON measurements (measured_at DESC);
CREATE INDEX IF NOT EXISTS tree_photos_tree_id_idx ON tree_photos (tree_id);

CREATE OR REPLACE VIEW tree_overview AS
SELECT
  t.id,
  s.scientific_name AS species,
  s.common_name AS species_common_name,
  t.planted_at,
  t.latitude,
  t.longitude,
  t.notes,
  t.created_at,
  p.code AS plot_code,
  p.area_ha AS plot_area_ha,
  pr.name AS project_name,
  pr.region AS project_region,
  o.name AS organisation_name,
  f.full_name AS farmer_name,
  (SELECT count(*) FROM measurements m WHERE m.tree_id = t.id) AS measurement_count,
  (SELECT m.height_cm FROM measurements m WHERE m.tree_id = t.id
    ORDER BY m.measured_at DESC LIMIT 1) AS latest_height_cm,
  (SELECT m.health FROM measurements m WHERE m.tree_id = t.id
    ORDER BY m.measured_at DESC LIMIT 1) AS latest_health,
  (SELECT ph.storage_key FROM tree_photos ph WHERE ph.tree_id = t.id
    ORDER BY ph.uploaded_at DESC LIMIT 1) AS photo_key
FROM trees t
JOIN plots p ON p.id = t.plot_id
JOIN projects pr ON pr.id = p.project_id
JOIN organisations o ON o.id = pr.organisation_id
JOIN species s ON s.id = t.species_id
LEFT JOIN farmers f ON f.id = t.farmer_id;
