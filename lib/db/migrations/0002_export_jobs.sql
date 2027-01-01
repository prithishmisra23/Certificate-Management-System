-- Background export jobs: a large "download all as ZIP" request runs here.
CREATE TABLE IF NOT EXISTS export_jobs (
  id serial PRIMARY KEY,
  org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  total integer NOT NULL DEFAULT 0,
  done integer NOT NULL DEFAULT 0,
  error text,
  filters jsonb,
  file_name text,
  size_bytes integer,
  created_at timestamp NOT NULL DEFAULT now(),
  finished_at timestamp
);
CREATE INDEX IF NOT EXISTS export_jobs_org_idx ON export_jobs (org_id, created_at DESC);
