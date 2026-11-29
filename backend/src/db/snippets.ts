import type { Db } from "./pool.js";
import type { SnippetResult } from "../review/ai.js";

export interface SnippetReview {
  id: number;
  user_id: number;
  language: string;
  code: string;
  summary: string;
  findings: SnippetResult["findings"];
  created_at: Date;
}

export const createSnippetReview = async (
  db: Db,
  snippet: { user_id: number; language: string; code: string; result: SnippetResult }
): Promise<SnippetReview> =>
  (
    await db.query<SnippetReview>(
      `INSERT INTO snippet_reviews (user_id, language, code, summary, findings)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING *`,
      [snippet.user_id, snippet.language, snippet.code, snippet.result.summary, JSON.stringify(snippet.result.findings)]
    )
  ).rows[0]!;

export const listSnippetReviews = async (db: Db, userId: number, limit = 20) =>
  (
    await db.query<SnippetReview>(
      `SELECT * FROM snippet_reviews WHERE user_id = $1 ORDER BY id DESC LIMIT $2`,
      [userId, limit]
    )
  ).rows;
