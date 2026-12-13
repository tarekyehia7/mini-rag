import path from "node:path";
import { z } from "zod";

// Every setting the app reads, checked once at startup. A missing or invalid value
// stops the program here with a clear message, instead of failing halfway through a sync.
const EnvSchema = z.object({
  DATABASE_URL: z.url(),
  FAQ_URL: z.url(),
  SNAPSHOT_DIR: z.string().default(path.join(import.meta.dirname, "..", "data", "snapshots")),
  FETCH_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  FETCH_RETRIES: z.coerce.number().int().min(0).default(3),
  // The sync refuses to delete more than this share of the documents in one run.
  SYNC_MAX_DELETE_RATIO: z.coerce.number().min(0).max(1).default(0.1),
  // Set to true for one run after checking that a large deletion is intended.
  SYNC_ALLOW_MASS_DELETE: z.stringbool().default(false),
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
