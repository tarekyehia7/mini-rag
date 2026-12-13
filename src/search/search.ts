import type pg from "pg";
import pgvector from "pgvector";
import { embed } from "../embedding/embed.ts";

export type SearchResult = {
  id: string;
  course: string;
  section: string;
  question: string;
  answer: string;
  distance: number; // 0 = same meaning; bigger = further apart
};

export async function search(pool: pg.Pool, question: string, limit = 5): Promise<SearchResult[]> {
  // 1. The user's question → 384 numbers, with the same model the FAQs were embedded with
  const vector = pgvector.toSql(await embed(question));

  // 2. The `limit` FAQs closest to it. <=> is cosine distance, the one the HNSW index was built for.
  const { rows } = await pool.query<SearchResult>(
    `SELECT id, course, section, question, answer, embedding <=> $1::vector AS distance
     FROM documents
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [vector, limit]
  );
  return rows;
}