-- Enable pgvector for semantic catalog search
CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "ProductContext" ADD COLUMN "embedding" vector(768);
