import { parseArgs } from "node:util";
import { loadConfig } from "../config.ts";
import { createPool } from "../db/pool.ts";
import { search } from "./search.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { limit: { type: "string", default: "5" } },
});
const question = positionals.join(" ");
if (!question) {
  console.error('Usage: npm run search -- "your question" [--limit 5]');
  process.exit(1);
}

const pool = createPool(loadConfig().DATABASE_URL);
try {
  const results = await search(pool, question, Number(values.limit));
  console.log(`\nQ: ${question}\n`);
  for (const [i, r] of results.entries()) {
    console.log(`${i + 1}. [${r.distance.toFixed(3)}] (${r.course}) ${r.question}`);
    console.log(`   ${r.answer.slice(0, 150).replaceAll("\n", " ")}…\n`);
  }
} finally {
  await pool.end();
}