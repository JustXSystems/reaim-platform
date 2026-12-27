CREATE TABLE IF NOT EXISTS studio_documents (
  project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  document JSONB NOT NULL,
  underlay JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
