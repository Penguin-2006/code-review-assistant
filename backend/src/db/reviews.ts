import type { Db } from "./pool.js";
import type { Finding, FindingInput, Review, ReviewStatus } from "./types.js";

export const MAX_ATTEMPTS = 3;

export const enqueueReview = async (
  db: Db,
  review: {
    repository_id: number;
    pr_number: number;
    pr_title: string;
    pr_url: string;
    pr_author: string | null;
    head_sha: string;
  }
): Promise<number | null> => {
  const inserted = await db.query<{ id: number }>(
    `INSERT INTO reviews (repository_id, pr_number, pr_title, pr_url, pr_author, head_sha)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (repository_id, pr_number, head_sha) DO NOTHING
     RETURNING id`,
    [review.repository_id, review.pr_number, review.pr_title, review.pr_url, review.pr_author, review.head_sha]
  );
  const id = inserted.rows[0]?.id ?? null;
  if (id !== null) {
    await db.query(
      `UPDATE reviews
          SET status = 'skipped', error = 'Superseded by a newer commit', completed_at = now()
        WHERE repository_id = $1 AND pr_number = $2 AND head_sha <> $3 AND status = 'queued'`,
      [review.repository_id, review.pr_number, review.head_sha]
    );
  }
  return id;
};

export const claimNextReview = async (db: Db): Promise<Review | null> =>
  (
    await db.query<Review>(
      `UPDATE reviews
          SET status = 'running', locked_at = now(), attempts = attempts + 1
        WHERE id = (
          SELECT id FROM reviews
           WHERE status = 'queued' AND run_at <= now()
           ORDER BY run_at, id
           FOR UPDATE SKIP LOCKED
           LIMIT 1
        )
        RETURNING *`
    )
  ).rows[0] ?? null;

export const recoverStaleReviews = async (db: Db, minutes = 10): Promise<number> =>
  (
    await db.query(
      `UPDATE reviews SET status = 'queued', locked_at = NULL
        WHERE status = 'running' AND locked_at < now() - make_interval(mins => $1)`,
      [minutes]
    )
  ).rowCount ?? 0;

export const completeReview = async (
  db: Db,
  id: number,
  result: { summary: string; files_reviewed: number; github_review_id: number | null; findings: FindingInput[] }
) => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM findings WHERE review_id = $1", [id]);
    for (const f of result.findings) {
      await client.query(
        `INSERT INTO findings (review_id, path, line, severity, category, message, suggestion)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, f.path, f.line, f.severity, f.category, f.message, f.suggestion ?? null]
      );
    }
    await client.query(
      `UPDATE reviews
          SET status = 'completed', summary = $2, files_reviewed = $3, github_review_id = $4,
              error = NULL, locked_at = NULL, completed_at = now()
        WHERE id = $1`,
      [id, result.summary, result.files_reviewed, result.github_review_id]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

export const skipReview = (db: Db, id: number, reason: string) =>
  db.query(
    `UPDATE reviews SET status = 'skipped', error = $2, locked_at = NULL, completed_at = now() WHERE id = $1`,
    [id, reason]
  );

export const retryOrFailReview = async (db: Db, review: Review, error: string): Promise<ReviewStatus> => {
  if (review.attempts < MAX_ATTEMPTS) {
    const delaySeconds = 30 * review.attempts ** 2;
    await db.query(
      `UPDATE reviews
          SET status = 'queued', locked_at = NULL, error = $2,
              run_at = now() + make_interval(secs => $3)
        WHERE id = $1`,
      [review.id, error, delaySeconds]
    );
    return "queued";
  }
  await db.query(
    `UPDATE reviews SET status = 'failed', locked_at = NULL, error = $2, completed_at = now() WHERE id = $1`,
    [review.id, error]
  );
  return "failed";
};

export type ReviewListItem = Review & { full_name: string; finding_count: number };

export const listReviews = async (
  db: Db,
  options: { repositoryIds: number[]; status?: ReviewStatus; before?: number; limit: number }
): Promise<ReviewListItem[]> => {
  const params: unknown[] = [options.repositoryIds, options.limit];
  const conditions = ["rv.repository_id = ANY($1::bigint[])"];
  if (options.status) {
    params.push(options.status);
    conditions.push(`rv.status = $${params.length}`);
  }
  if (options.before) {
    params.push(options.before);
    conditions.push(`rv.id < $${params.length}`);
  }
  return (
    await db.query<ReviewListItem>(
      `SELECT rv.*, r.full_name,
              (SELECT COUNT(*)::int FROM findings f WHERE f.review_id = rv.id) AS finding_count
         FROM reviews rv
         JOIN repositories r ON r.id = rv.repository_id
        WHERE ${conditions.join(" AND ")}
        ORDER BY rv.id DESC
        LIMIT $2`,
      params
    )
  ).rows;
};

export const getReview = async (db: Db, id: number) =>
  (
    await db.query<Review & { full_name: string }>(
      `SELECT rv.*, r.full_name FROM reviews rv JOIN repositories r ON r.id = rv.repository_id WHERE rv.id = $1`,
      [id]
    )
  ).rows[0] ?? null;

export const getFindings = async (db: Db, reviewId: number) =>
  (
    await db.query<Finding>(
      `SELECT * FROM findings WHERE review_id = $1
        ORDER BY CASE severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, path, line`,
      [reviewId]
    )
  ).rows;

export const reviewStats = async (db: Db, repositoryIds: number[]) =>
  (
    await db.query<{ status: ReviewStatus; count: number }>(
      `SELECT status, COUNT(*)::int AS count FROM reviews
        WHERE repository_id = ANY($1::bigint[]) GROUP BY status`,
      [repositoryIds]
    )
  ).rows;

export const requeueFailedReview = async (db: Db, id: number): Promise<boolean> =>
  (
    await db.query(
      `UPDATE reviews
          SET status = 'queued', attempts = 0, run_at = now(), error = NULL, locked_at = NULL, completed_at = NULL
        WHERE id = $1 AND status = 'failed'`,
      [id]
    )
  ).rowCount === 1;
