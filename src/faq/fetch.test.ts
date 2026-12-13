import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchJSON, HttpError, type FetchOptions } from "./fetch.ts";

// A fake fetch that returns the given responses in order, and counts the calls
function fakeFetch(...responses: (Response | Error)[]) {
  let calls = 0;
  const impl = (async () => {
    const next = responses[calls++];
    if (!next) throw new Error("unexpected extra call");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;
  return { impl, calls: () => calls };
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const status = (code: number) => new Response("", { status: code });
const opts = (fetchImpl: typeof fetch): FetchOptions => ({ timeoutMs: 1000, retries: 3, fetchImpl, sleep: async () => {} });

describe("fetchJSON", () => {
  it("retries temporary failures (network error, 503, 429) and then succeeds", async () => {
    const f = fakeFetch(new TypeError("fetch failed"), status(503), status(429), json({ ok: true }));
    assert.deepEqual(await fetchJSON("https://x.test", opts(f.impl)), { ok: true });
    assert.equal(f.calls(), 4);
  });

  it("does not retry a 404", async () => {
    const f = fakeFetch(status(404));
    await assert.rejects(fetchJSON("https://x.test", opts(f.impl)), (err) => err instanceof HttpError && err.status === 404);
    assert.equal(f.calls(), 1);
  });

  it("gives up after the configured number of retries", async () => {
    const f = fakeFetch(status(500), status(500), status(500), status(500));
    await assert.rejects(fetchJSON("https://x.test", opts(f.impl)), /500/);
    assert.equal(f.calls(), 4); // 1 attempt + 3 retries
  });
});
