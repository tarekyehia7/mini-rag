import { contentHash } from "../faq/content.ts";
import type { FAQ } from "../faq/schema.ts";

export type ExistingDoc = { contentHash: string; embeddingModel: string };

export type SyncPlan = {
  toInsert: FAQ[]; // not in the database yet
  toUpdate: FAQ[]; // text changed, or embedded with a different model
  toDelete: string[]; // in the database but no longer in the source
  skipped: number; // unchanged
};

// Decides what the sync must do. No I/O here, so every case is easy to test.
export function planSync(faqs: FAQ[], existing: Map<string, ExistingDoc>, model: string): SyncPlan {
  const plan: SyncPlan = { toInsert: [], toUpdate: [], toDelete: [], skipped: 0 };

  for (const faq of faqs) {
    const doc = existing.get(faq.id);
    if (!doc) plan.toInsert.push(faq);
    else if (doc.contentHash !== contentHash(faq) || doc.embeddingModel !== model) plan.toUpdate.push(faq);
    else plan.skipped++;
  }

  const sourceIds = new Set(faqs.map((f) => f.id));
  plan.toDelete = [...existing.keys()].filter((id) => !sourceIds.has(id));
  return plan;
}

export class MassDeleteError extends Error {}

// Last line of defence: even a source that passes validation shouldn't wipe out a large part
// of the data in one run without a person confirming it.
export function assertDeleteWithinLimit(plan: SyncPlan, existingCount: number, maxRatio: number): void {
  if (existingCount === 0) return;
  const ratio = plan.toDelete.length / existingCount;
  if (ratio > maxRatio) {
    throw new MassDeleteError(
      `refusing to delete ${plan.toDelete.length} of ${existingCount} documents ` +
        `(${(ratio * 100).toFixed(1)}% > limit ${(maxRatio * 100).toFixed(1)}%). ` +
        `If this is intended, run once with SYNC_ALLOW_MASS_DELETE=true.`
    );
  }
}
