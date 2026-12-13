import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "../config.ts";
import { errorFields, log } from "../logger.ts";
import { createPool, withAdvisoryLock } from "./pool.ts";

const MIGRATIONS_DIR = path.join(import.meta.dirname, "migrations");
const MIGRATION_LOCK_KEY = 4_242_000; // any fixed number; must differ from the sync's lock

// Applies every .sql file in migrations/ that hasn't been applied yet, in name order.
// Each file runs in its own transaction: it applies completely or not at all.
export async function migrate(databaseUrl: string): Promise<void> {
  const pool = createPool(databaseUrl);
  try {
    const lock = await withAdvisoryLock(pool, MIGRATION_LOCK_KEY, async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
        version    TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

      const { rows } = await pool.query<{ version: string }>("SELECT version FROM schema_migrations");
      const applied = new Set(rows.map((r) => r.version));
      const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();

      for (const file of files) {
        if (applied.has(file)) continue;
        const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(sql);
          await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
          await client.query("COMMIT");
          log.info("migration applied", { file });
        } catch (err) {
          await client.query("ROLLBACK");
          throw new Error(`migration ${file} failed: ${err instanceof Error ? err.message : err}`);
        } finally {
          client.release();
        }
      }
    });
    if (!lock.acquired) throw new Error("another migration is running");
    log.info("migrations up to date");
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  try {
    await migrate(loadConfig().DATABASE_URL);
  } catch (err) {
    log.error("migration failed", errorFields(err));
    process.exitCode = 1;
  }
}
