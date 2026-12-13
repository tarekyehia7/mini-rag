-- The original schema. IF NOT EXISTS lets this run on a database created earlier from schema.sql.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS sync_runs (
  id          serial PRIMARY KEY,
  status      TEXT NOT NULL,
  inserted    INTEGER NOT NULL,
  updated     INTEGER NOT NULL,
  deleted     INTEGER NOT NULL,
  skipped     INTEGER NOT NULL,
  started_at  TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  error       TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id           TEXT PRIMARY KEY,
  course       TEXT NOT NULL,
  section      TEXT NOT NULL,
  question     TEXT NOT NULL,
  answer       TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  embedding    vector(384) NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
