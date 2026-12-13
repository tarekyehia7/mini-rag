import { z } from "zod";
import { log } from "../logger.ts";
import { CourseIndexSchema, validateFAQs, type FAQ } from "./schema.ts";

export type FetchOptions = {
  timeoutMs: number;
  retries: number;
  // Replaceable in tests, so they run without the network or real waiting.
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(status: number, url: string) {
    super(`GET ${url} → ${status}`);
    this.status = status;
    this.url = url;
  }
}

// Network errors, timeouts, 429 and 5xx are usually temporary; other 4xx and bad JSON are not.
function isRetryable(err: unknown): boolean {
  if (err instanceof HttpError) return err.status === 429 || err.status >= 500;
  return !(err instanceof SyntaxError);
}

export async function fetchJSON(url: string | URL, opts: FetchOptions): Promise<unknown> {
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await doFetch(url, { signal: AbortSignal.timeout(opts.timeoutMs) });
      if (!res.ok) throw new HttpError(res.status, String(url));
      return await res.json();
    } catch (err) {
      if (!isRetryable(err) || attempt >= opts.retries) throw err;
      // Exponential backoff with jitter: 0.5s, 1s, 2s… plus up to 250ms random
      const delayMs = Math.round(500 * 2 ** attempt + Math.random() * 250);
      log.warn("fetch failed, retrying", { url: String(url), attempt: attempt + 1, delayMs, error: String(err) });
      await sleep(delayMs);
    }
  }
}

export async function fetchFAQs(indexUrl: string, opts: FetchOptions): Promise<FAQ[]> {
  const parsed = CourseIndexSchema.safeParse(await fetchJSON(indexUrl, opts));
  if (!parsed.success) throw new Error(`course index ${indexUrl} is invalid:\n${z.prettifyError(parsed.error)}`);
  const courses = parsed.data;

  // Course paths are relative to the folder above the index: …/faq/json/courses.json → …/faq/
  const baseUrl = new URL("..", indexUrl);

  const perCourse = await Promise.all(
    courses.map(async (c) => {
      const raw = await fetchJSON(new URL(c.path.slice(1), baseUrl), opts);
      const faqs = validateFAQs(raw, `course ${c.course}`);

      // An incomplete source would make the sync delete documents that still exist.
      if (faqs.length !== c.questions_count) {
        throw new Error(`course ${c.course}: index says ${c.questions_count} questions, file has ${faqs.length}`);
      }
      const misplaced = faqs.find((f) => f.course !== c.course);
      if (misplaced) throw new Error(`course ${c.course}: FAQ ${misplaced.id} says course "${misplaced.course}"`);
      return faqs;
    })
  );

  // Ids must be unique across courses too, not only within one
  return validateFAQs(perCourse.flat(), "all courses");
}
