-- Participant side: certificates a signed-in user saved to their own profile.
CREATE TABLE IF NOT EXISTS saved_certificates (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  certificate_id integer NOT NULL REFERENCES certificates(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_certificates_user_cert_idx ON saved_certificates (user_id, certificate_id);
