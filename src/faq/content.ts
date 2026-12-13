import { createHash } from "node:crypto";
import type { FAQ } from "./schema.ts";

// ASCII "unit separator": a control character that never appears in FAQ text,
// so the boundaries between fields can't be shifted by the text itself.
const SEP = "\x1f";

export function contentText(faq: FAQ): string {
  return [faq.course, faq.section, faq.question, faq.answer].join(SEP);
}

// The fingerprint of a FAQ: it changes when any of its text changes, and only then.
export function contentHash(faq: FAQ): string {
  return createHash("sha256").update(contentText(faq), "utf8").digest("hex");
}

// The text the model reads. Plain separators: the model doesn't understand \x1f.
export function embeddingText(faq: FAQ): string {
  return `${faq.section}\n\n${faq.question}\n\n${faq.answer}`;
}
