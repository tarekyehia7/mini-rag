import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contentHash } from "../faq/content.ts";
import type { FAQ } from "../faq/schema.ts";
import { assertDeleteWithinLimit, MassDeleteError, planSync, type ExistingDoc } from "./plan.ts";

const MODEL = "model-a";
const faq = (id: string, answer = "x"): FAQ => ({ id, course: "c", section: "s", question: "q", answer });
const stored = (f: FAQ, model = MODEL): [string, ExistingDoc] => [f.id, { contentHash: contentHash(f), embeddingModel: model }];

describe("planSync", () => {
  it("sorts every FAQ into insert, update, delete or skip", () => {
    const unchanged = faq("same");
    const existing = new Map([stored(unchanged), stored(faq("edited", "old")), stored(faq("gone"))]);
    const plan = planSync([unchanged, faq("edited", "new"), faq("brand-new")], existing, MODEL);

    assert.deepEqual(plan.toInsert.map((f) => f.id), ["brand-new"]);
    assert.deepEqual(plan.toUpdate.map((f) => f.id), ["edited"]);
    assert.deepEqual(plan.toDelete, ["gone"]);
    assert.equal(plan.skipped, 1);
  });

  it("re-embeds unchanged text when the model changed", () => {
    const f = faq("a");
    const plan = planSync([f], new Map([stored(f, "old-model")]), MODEL);
    assert.deepEqual(plan.toUpdate.map((x) => x.id), ["a"]);
  });

  it("inserts everything into an empty database", () => {
    const plan = planSync([faq("a"), faq("b")], new Map(), MODEL);
    assert.equal(plan.toInsert.length, 2);
  });
});

describe("assertDeleteWithinLimit", () => {
  const plan = (deletes: number) => ({ toInsert: [], toUpdate: [], skipped: 0, toDelete: Array(deletes).fill("id") });

  it("allows deletions up to the limit", () => {
    assert.doesNotThrow(() => assertDeleteWithinLimit(plan(10), 100, 0.1));
  });

  it("refuses deletions over the limit", () => {
    assert.throws(() => assertDeleteWithinLimit(plan(11), 100, 0.1), MassDeleteError);
  });

  it("allows anything on an empty database", () => {
    assert.doesNotThrow(() => assertDeleteWithinLimit(plan(0), 0, 0.1));
  });
});
