CREATE TABLE IF NOT EXISTS compliance_packs (
  id SERIAL PRIMARY KEY,
  key TEXT NOT NULL,
  version TEXT NOT NULL,
  name TEXT NOT NULL,
  jurisdiction JSONB NOT NULL,
  aliases JSONB,
  extends TEXT,
  effective_from DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'retired')),
  reviewed_by TEXT,
  checksum TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (key, version)
);

CREATE INDEX IF NOT EXISTS compliance_packs_key_idx ON compliance_packs (key);

CREATE TABLE IF NOT EXISTS compliance_rules (
  id SERIAL PRIMARY KEY,
  pack_id INTEGER NOT NULL REFERENCES compliance_packs(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  source_code TEXT NOT NULL,
  source_clause TEXT NOT NULL,
  source_url TEXT,
  measure TEXT NOT NULL,
  applies_when JSONB,
  requires JSONB,
  "limit" JSONB,
  params JSONB,
  merge TEXT,
  suggestion TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (pack_id, topic)
);

CREATE INDEX IF NOT EXISTS compliance_rules_pack_id_idx ON compliance_rules (pack_id);
