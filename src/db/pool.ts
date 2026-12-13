import pg from "pg";
import { errorFields, log } from "../logger.ts";

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, max: 5 });
  // Without this listener, a dropped idle connection crashes the whole process.
  pool.on("error", (err) => log.error("idle database client error", errorFields(err)));
  return pool;
}

// Runs fn while holding a Postgres advisory lock, so two processes never do the same job at once.
// When another process already holds the lock, fn doesn't run and `acquired` is false.
export async function withAdvisoryLock<T>(
  pool: pg.Pool,
  key: number,
  fn: () => Promise<T>
): Promise<{ acquired: false } | { acquired: true; result: T }> {
  // The lock belongs to one connection, so the same client must take it and give it back.
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [key]);
    if (!rows[0]?.locked) return { acquired: false };
    try {
      return { acquired: true, result: await fn() };
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [key]);
    }
  } finally {
    client.release();
  }
}
