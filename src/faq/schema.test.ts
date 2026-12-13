import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateFAQs } from "./schema.ts";

const good = { id: "a", course: "c", section: "s", question: "q", answer: "x" };

describe("validateFAQs", () => {
  it("returns valid records unchanged", () => {
    const withSpaces = { ...good, answer: "  x  " };
    assert.deepEqual(validateFAQs([withSpaces], "test"), [withSpaces]);
  });

  it("rejects input that is not an array", () => {
    assert.throws(() => validateFAQs({}, "test"), /expected an array/);
  });

  it("reports every bad record at once: missing, empty, duplicate, not an object", () => {
    const data = [good, { ...good, id: "b", answer: undefined }, { ...good, id: "c", section: "  " }, good, null];
    assert.throws(
      () => validateFAQs(data, "test"),
      (err: Error) => {
        assert.match(err.message, /4 invalid records/);
        assert.match(err.message, /#1 \(id: b\): answer/);
        assert.match(err.message, /#2 \(id: c\): section is empty/);
        assert.match(err.message, /#3 \(id: a\): duplicate id/);
        assert.match(err.message, /#4 \(id: undefined\)/);
        return true;
      }
    );
  });
});
