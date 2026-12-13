import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contentHash } from "./content.ts";
import type { FAQ } from "./schema.ts";

const base: FAQ = { id: "x", course: "c", section: "s", question: "Can I still join?", answer: "Yes, until week 2." };

describe("contentHash", () => {
  it("is deterministic: same FAQ, same 64-char hex hash", () => {
    assert.equal(contentHash(base), contentHash({ ...base }));
    assert.match(contentHash(base), /^[0-9a-f]{64}$/);
  });

  it("changes when one character of the answer changes", () => {
    assert.notEqual(contentHash(base), contentHash({ ...base, answer: "Yes, until week 4." }));
  });

  it("keeps field boundaries: ab|c and a|bc hash differently", () => {
    assert.notEqual(
      contentHash({ ...base, question: "ab", answer: "c" }),
      contentHash({ ...base, question: "a", answer: "bc" })
    );
  });

  it("includes the course", () => {
    assert.notEqual(contentHash(base), contentHash({ ...base, course: "other" }));
  });

  it("ignores the id", () => {
    assert.equal(contentHash(base), contentHash({ ...base, id: "y" }));
  });
});
