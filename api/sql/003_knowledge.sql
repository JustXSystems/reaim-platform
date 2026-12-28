CREATE TABLE IF NOT EXISTS knowledge_domains (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS knowledge_entries (
  id SERIAL PRIMARY KEY,
  domain_key TEXT NOT NULL REFERENCES knowledge_domains(key) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  "group" TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (domain_key, key)
);

CREATE TABLE IF NOT EXISTS knowledge_parameters (
  id SERIAL PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  type TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  minimum DOUBLE PRECISION,
  maximum DOUBLE PRECISION,
  step DOUBLE PRECISION,
  options JSONB,
  rationale TEXT NOT NULL DEFAULT '',
  default_value JSONB NOT NULL,
  value JSONB NOT NULL,
  refined BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entry_id, key)
);

CREATE TABLE IF NOT EXISTS knowledge_revisions (
  id SERIAL PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  changes JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
