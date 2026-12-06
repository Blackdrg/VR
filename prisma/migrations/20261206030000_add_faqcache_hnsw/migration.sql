-- Enable pgvector and create partial HNSW index for L2 semantic FAQ lookup
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "FaqCache" ADD COLUMN IF NOT EXISTS "embedding" vector(768);

CREATE INDEX IF NOT EXISTS "FaqCache_embedding_hnsw_idx"
ON "FaqCache"
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64)
WHERE "invalidatedAt" IS NULL;
