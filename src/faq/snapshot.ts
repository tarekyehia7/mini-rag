import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { validateFAQs, type FAQ } from "./schema.ts";

// One file per day, e.g. faqs-2026-12-13.json. A second run on the same day replaces it.
export async function saveSnapshot(faqs: FAQ[], dir: string, now = new Date()): Promise<string> {
  const day = now.toLocaleDateString("en-CA"); // local date as YYYY-MM-DD
  const file = path.join(dir, `faqs-${day}.json`);
  const tmp = `${file}.${process.pid}.tmp`;

  await mkdir(dir, { recursive: true });
  // Write to a temporary file, then rename: a crash mid-write never leaves a half-written snapshot.
  await writeFile(tmp, JSON.stringify(faqs, null, 2));
  await rename(tmp, file);
  return file;
}

export async function loadSnapshot(file: string): Promise<FAQ[]> {
  return validateFAQs(JSON.parse(await readFile(file, "utf8")), file);
}
