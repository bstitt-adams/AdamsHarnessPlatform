-- Adams Platform: NoSQL document store on PostgreSQL (JSONB)
-- Firestore model: every collection/doc is a row; data lives in `data` JSONB.
-- Apply once on the flexible server:
--   psql "host=... dbname=postgres user=adamsadmin" -f database/schema-documents.sql

CREATE TABLE IF NOT EXISTS documents (
    collection  TEXT        NOT NULL,
    id          TEXT        NOT NULL,
    data        JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (collection, id)
);

-- Query workloads filter on arbitrary JSONB paths -> GIN index.
-- whereSql emits `data @> '{...}'` containment terms for == / in /
-- array-contains(-any) so this single index serves every field predicate.
CREATE INDEX IF NOT EXISTS documents_data_gin ON documents USING GIN (data);
-- Collection-wide scans / ordering by doc id.
CREATE INDEX IF NOT EXISTS documents_collection_id ON documents (collection, id);
-- List views sorted by recency: WHERE collection = $1 ORDER BY data->'createdAt' DESC, id
CREATE INDEX IF NOT EXISTS documents_collection_created_at
    ON documents (collection, (data -> 'createdAt') DESC, id);

-- updated_at trigger
CREATE OR REPLACE FUNCTION documents_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_documents_touch ON documents;
CREATE TRIGGER trg_documents_touch
    BEFORE UPDATE ON documents
    FOR EACH ROW EXECUTE FUNCTION documents_touch_updated_at();
