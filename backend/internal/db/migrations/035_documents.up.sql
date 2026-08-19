-- AI documents: a document is a titled, themed, long-form Markdown page generated
-- by a text LLM and edited by the user in the Documents studio (Gamma-style "doc"
-- output — continuous prose + sections, not slides). Content is GitHub-flavored
-- Markdown, rendered client-side and exportable to PDF / Markdown / DOCX.
CREATE TABLE IF NOT EXISTS documents (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL DEFAULT '',
    theme      TEXT NOT NULL DEFAULT 'commons',
    locale     TEXT NOT NULL DEFAULT 'en',     -- content language of the document
    prompt     TEXT NOT NULL DEFAULT '',       -- the original generation prompt
    content    TEXT NOT NULL DEFAULT '',       -- the document body (Markdown)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_user_idx ON documents (user_id, updated_at DESC);
