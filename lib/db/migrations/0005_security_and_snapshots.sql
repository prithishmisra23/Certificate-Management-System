-- 0005: Per-org email quota, immutable certificate template snapshots, and stored design assets.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS daily_email_quota integer NOT NULL DEFAULT 100;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS template_html_snapshot text;

CREATE TABLE IF NOT EXISTS stored_assets (
  id serial PRIMARY KEY,
  asset_key text NOT NULL UNIQUE,
  org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  storage_backend text NOT NULL,
  storage_path text,
  data_base64 text,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stored_assets_org_idx ON stored_assets (org_id, created_at DESC);
