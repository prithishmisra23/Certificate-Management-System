-- CertStack certificate revocation is a soft-delete operation.
-- Existing certificates remain in the database for audit and verification history.
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS revoked_at timestamp;
