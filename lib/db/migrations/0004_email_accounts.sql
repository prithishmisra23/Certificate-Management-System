-- A connected mailbox (Gmail via OAuth) for an organization, used to send certificates.
CREATE TABLE IF NOT EXISTS email_accounts (
  id serial PRIMARY KEY,
  org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'gmail',
  email text NOT NULL,
  refresh_token text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS email_accounts_org_provider_idx ON email_accounts (org_id, provider);
