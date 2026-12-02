-- Adds the fields needed to render the full biometrics result in the inbox.
-- Safe to run on an existing database: every column is IF NOT EXISTS.
ALTER TABLE media_contributions
  ADD COLUMN IF NOT EXISTS biometric_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS source_media_id TEXT,
  ADD COLUMN IF NOT EXISTS uploader_name VARCHAR(255);
