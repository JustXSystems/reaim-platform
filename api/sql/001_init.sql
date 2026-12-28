CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  area_sqft INTEGER NOT NULL DEFAULT 0,
  seats INTEGER NOT NULL DEFAULT 0,
  density_sqft INTEGER NOT NULL DEFAULT 0,
  finish_level TEXT NOT NULL DEFAULT 'standard',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO projects (name, city, area_sqft, seats, density_sqft, finish_level, status)
SELECT 'Corporate office pilot', 'Bengaluru', 4200, 40, 105, 'standard', 'draft'
WHERE NOT EXISTS (SELECT 1 FROM projects);
