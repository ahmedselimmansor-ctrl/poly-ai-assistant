-- 027: move generated-media blobs to Google Cloud Storage. Cloud SQL keeps
-- only the object path + metadata (owner, kind, model, prompt, mime, size,
-- created_at); gcs_path = '' means the asset still lives in the legacy BYTEA
-- column (dual-read keeps every old asset servable with zero migration risk).
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS gcs_path TEXT NOT NULL DEFAULT '';
