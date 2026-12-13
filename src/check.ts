import { loadConfig } from "./config.ts";
import { createPool } from "./db/pool.ts";

const pool = createPool(loadConfig().DATABASE_URL);

const countRows = async (table: "documents" | "sync_runs"): Promise<number> => {
    const { rows } = await pool.query(`
  SELECT
    (SELECT count(*)::int FROM documents) AS documents,
    (SELECT count(*)::int FROM sync_runs) AS sync_runs
`);
    return rows[0][table] as number;
};


countRows("documents").then((count) => {
    console.log(`Documents count: ${count}`);
}).finally(async () => {
    await pool.end();
});