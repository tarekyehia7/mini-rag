import { z } from "zod";

// Non-empty after trimming, but stored as received: trimming would change the content hash.
const text = z.string().refine((s) => s.trim().length > 0, "is empty");

export const FAQSchema = z.object({
  id: text,
  course: text,
  section: text,
  question: text,
  answer: text,
});
export type FAQ = z.infer<typeof FAQSchema>;

export const CourseIndexSchema = z
  .array(
    z.object({
      course: text,
      course_name: z.string(),
      path: text.refine((p) => p.startsWith("/"), "must start with /"),
      questions_count: z.number().int().nonnegative(),
    })
  )
  .min(1, "course index is empty");
export type Course = z.infer<typeof CourseIndexSchema>[number];

const MAX_LISTED_PROBLEMS = 50;

// Checks every record and reports all problems at once, not only the first.
// `id` is the primary key in `documents`, so a repeated id is also an error.
export function validateFAQs(data: unknown, source: string): FAQ[] {
  if (!Array.isArray(data)) throw new Error(`${source}: expected an array of FAQs`);

  const problems: string[] = [];
  const seen = new Set<string>();
  const faqs: FAQ[] = [];

  data.forEach((record, i) => {
    const result = FAQSchema.safeParse(record);
    if (!result.success) {
      const id = (record as { id?: unknown } | null)?.id;
      const detail = result.error.issues.map((is) => `${is.path.join(".") || "record"} ${is.message}`);
      problems.push(`#${i} (id: ${String(id)}): ${detail.join("; ")}`);
      return;
    }
    if (seen.has(result.data.id)) {
      problems.push(`#${i} (id: ${result.data.id}): duplicate id`);
      return;
    }
    seen.add(result.data.id);
    faqs.push(result.data);
  });

  if (problems.length > 0) {
    const listed = problems.slice(0, MAX_LISTED_PROBLEMS).join("\n");
    const more = problems.length > MAX_LISTED_PROBLEMS ? `\n… and ${problems.length - MAX_LISTED_PROBLEMS} more` : "";
    throw new Error(`${source}: ${problems.length} invalid records\n${listed}${more}`);
  }
  return faqs;
}
