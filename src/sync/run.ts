import { parseArgs } from "node:util";
import type pg from "pg";
import pgvector from "pgvector";
import { loadConfig, type Config } from "../config.ts";
import { createPool, withAdvisoryLock } from "../db/pool.ts";
import { embedBatch, EMBEDDING_MODEL } from "../embedding/embed.ts";
import { contentHash, embeddingText } from "../faq/content.ts";
import { fetchFAQs } from "../faq/fetch.ts";
import type { FAQ } from "../faq/schema.ts";
import { loadSnapshot, saveSnapshot } from "../faq/snapshot.ts";
import { errorFields, log } from "../logger.ts";
import { assertDeleteWithinLimit, planSync, type ExistingDoc } from "./plan.ts";

const SYNC_LOCK_KEY = 4_242_001; // any fixed number; every sync process uses the same one
const EMBED_BATCH_SIZE = 32;
const WRITE_BATCH_SIZE = 500;

type Counts = { inserted: number; updated: number; deleted: number; skipped: number };

async function loadFAQs(config: Config, snapshotFile: string | undefined): Promise<FAQ[]> {
  if (snapshotFile) {
    const faqs = await loadSnapshot(snapshotFile);
    log.info("loaded snapshot", { file: snapshotFile, count: faqs.length });
    return faqs;
  }
  const faqs = await fetchFAQs(config.FAQ_URL, { timeoutMs: config.FETCH_TIMEOUT_MS, retries: config.FETCH_RETRIES });
  const file = await saveSnapshot(faqs, config.SNAPSHOT_DIR);
  log.info("fetched FAQs", { count: faqs.length, snapshot: file });
  return faqs;
}

async function embedAll(faqs: FAQ[]): Promise<string[]> {
  const vectors: string[] = [];
  for (let i = 0; i < faqs.length; i += EMBED_BATCH_SIZE) {
    const batch = faqs.slice(i, i + EMBED_BATCH_SIZE);
    const embedded = await embedBatch(batch.map(embeddingText));
    vectors.push(...embedded.map((v) => pgvector.toSql(v) as string));
    log.info("embedding progress", { done: vectors.length, total: faqs.length });
  }
  return vectors;
}

// Writes many rows per query: each column is sent as one array, and unnest turns the arrays back into rows.
async function upsertBatch(client: pg.PoolClient, faqs: FAQ[], vectors: string[]): Promise<void> {
  await client.query(
    `INSERT INTO documents (id, course, section, question, answer, content_hash, embedding_model, embedding)
     SELECT t.id, t.course, t.section, t.question, t.answer, t.content_hash, t.embedding_model, t.embedding::vector
     FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[])
       AS t(id, course, section, question, answer, content_hash, embedding_model, embedding)
     ON CONFLICT (id) DO UPDATE SET
       course = EXCLUDED.course, section = EXCLUDED.section,
       question = EXCLUDED.question, answer = EXCLUDED.answer,
       content_hash = EXCLUDED.content_hash, embedding_model = EXCLUDED.embedding_model,
       embedding = EXCLUDED.embedding, updated_at = now()`,
    [
      faqs.map((f) => f.id),
      faqs.map((f) => f.course),
      faqs.map((f) => f.section),
      faqs.map((f) => f.question),
      faqs.map((f) => f.answer),
      faqs.map(contentHash),
      faqs.map(() => EMBEDDING_MODEL),
      vectors,
    ]
  );
}

async function sync(pool: pg.Pool, config: Config, snapshotFile: string | undefined): Promise<Counts> {
  // 1. Load and validate the source. Any problem throws here, before the database changes.
  const faqs = await loadFAQs(config, snapshotFile);

  // 2. Compare with what the database has
  const { rows } = await pool.query<{ id: string; content_hash: string; embedding_model: string }>(
    "SELECT id, content_hash, embedding_model FROM documents"
  );
  const existing = new Map<string, ExistingDoc>(
    rows.map((r) => [r.id, { contentHash: r.content_hash, embeddingModel: r.embedding_model }])
  );
  const plan = planSync(faqs, existing, EMBEDDING_MODEL);
  log.info("sync plan", {
    insert: plan.toInsert.length,
    update: plan.toUpdate.length,
    delete: plan.toDelete.length,
    skip: plan.skipped,
  });

  if (!config.SYNC_ALLOW_MASS_DELETE) assertDeleteWithinLimit(plan, existing.size, config.SYNC_MAX_DELETE_RATIO);

  // 3. Embed outside the transaction: it is slow, and the database shouldn't wait on it
  const toWrite = [...plan.toInsert, ...plan.toUpdate];
  const vectors = await embedAll(toWrite);

  // 4. Write everything in one transaction: all of it lands, or none of it does
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (let i = 0; i < toWrite.length; i += WRITE_BATCH_SIZE) {
      await upsertBatch(client, toWrite.slice(i, i + WRITE_BATCH_SIZE), vectors.slice(i, i + WRITE_BATCH_SIZE));
    }
    if (plan.toDelete.length > 0) {
      await client.query("DELETE FROM documents WHERE id = ANY($1::text[])", [plan.toDelete]);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return { inserted: plan.toInsert.length, updated: plan.toUpdate.length, deleted: plan.toDelete.length, skipped: plan.skipped };
}

// Records the run in sync_runs, whether it succeeds or fails
async function recordedSync(pool: pg.Pool, config: Config, snapshotFile: string | undefined): Promise<void> {
  // We hold the lock, so any run still marked 'running' belongs to a process that died mid-sync
  const stale = await pool.query(
    `UPDATE sync_runs SET status = 'abandoned', finished_at = now(), error = 'process stopped before finishing'
     WHERE status = 'running'`
  );
  if (stale.rowCount) log.warn("marked stale runs as abandoned", { count: stale.rowCount });

  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO sync_runs (status, inserted, updated, deleted, skipped, started_at)
     VALUES ('running', 0, 0, 0, 0, now()) RETURNING id`
  );
  const runId = rows[0]!.id;
  const startedAt = Date.now();
  log.info("sync started", { runId, model: EMBEDDING_MODEL, source: snapshotFile ?? config.FAQ_URL });

  try {
    const c = await sync(pool, config, snapshotFile);
    await pool.query(
      `UPDATE sync_runs SET status = 'success', inserted = $2, updated = $3, deleted = $4, skipped = $5,
       finished_at = now() WHERE id = $1`,
      [runId, c.inserted, c.updated, c.deleted, c.skipped]
    );
    log.info("sync finished", { runId, ...c, durationMs: Date.now() - startedAt });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await pool.query(`UPDATE sync_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`, [
      runId,
      message.slice(0, 10_000),
    ]);
    throw err;
  }
}

// Usage: npm run sync [-- --snapshot data/snapshots/faqs-2026-12-13.json]
// --snapshot re-syncs from a saved file instead of the live source (for recovery or replays).
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { snapshot: { type: "string" } } });
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  try {
    const lock = await withAdvisoryLock(pool, SYNC_LOCK_KEY, () => recordedSync(pool, config, values.snapshot));
    if (!lock.acquired) log.warn("another sync is already running, exiting");
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (err) {
    log.error("sync failed", errorFields(err));
    process.exitCode = 1; // non-zero exit so the scheduler can alert
  }
}
