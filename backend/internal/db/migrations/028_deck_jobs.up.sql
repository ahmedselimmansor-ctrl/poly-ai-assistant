-- Async deck-generation jobs: POST /api/presentations/generate returns a job
-- id immediately and a background goroutine walks the phases; the studio
-- polls GET /api/presentations/jobs/{id}. DB-backed (not in-memory) because
-- the backend runs 2+ replicas behind one Service and the poll can land on a
-- different pod than the one running the job.
CREATE TABLE IF NOT EXISTS deck_jobs (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    phase      TEXT NOT NULL DEFAULT 'structure',  -- structure|images|saving|done|failed
    deck_id    UUID,
    error      TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deck_jobs_user_idx ON deck_jobs (user_id, created_at DESC);
