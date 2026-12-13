-- Which model made each embedding. Vectors from different models can't be compared,
-- so changing the model must re-embed every row even when the text is unchanged.
ALTER TABLE documents ADD COLUMN embedding_model TEXT;
UPDATE documents SET embedding_model = 'Xenova/all-MiniLM-L6-v2';  -- the only model used before this migration
ALTER TABLE documents ALTER COLUMN embedding_model SET NOT NULL;

-- Similarity search without reading every row. Cosine distance matches how the vectors are compared.
CREATE INDEX documents_embedding_hnsw ON documents USING hnsw (embedding vector_cosine_ops);
CREATE INDEX documents_course_idx ON documents (course);

ALTER TABLE sync_runs
  ADD CONSTRAINT sync_runs_status_check CHECK (status IN ('running', 'success', 'failed', 'abandoned'));
