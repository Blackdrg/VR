-- Add HNSW cosine index on ProductContext.embedding for fast semantic catalog search & Alternative Rescue
CREATE EXTENSION IF NOT EXISTS vector;

CREATE INDEX IF NOT EXISTS "ProductContext_embedding_hnsw_idx"
ON "ProductContext"
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64)
WHERE embedding IS NOT NULL;
