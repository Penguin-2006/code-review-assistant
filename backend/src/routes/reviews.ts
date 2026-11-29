import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/session.js";
import { listAccessibleRepositoryIds } from "../db/repositories.js";
import { getFindings, getReview, listReviews, requeueFailedReview, reviewStats } from "../db/reviews.js";
import { REVIEW_STATUSES } from "../db/types.js";
import type { AppDeps } from "../deps.js";
import { HttpError, notFound } from "../errors.js";
import { idParam } from "./repos.js";

export const listQuery = z.object({
  repository: idParam.optional(),
  status: z.enum(REVIEW_STATUSES).optional(),
  before: idParam.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});

export const reviewRoutes = (deps: AppDeps): Router => {
  const router = Router();
  router.use(requireAuth(deps.config.JWT_SECRET));

  router.get("/", async (req, res) => {
    const query = listQuery.parse(req.query);
    let repositoryIds = await listAccessibleRepositoryIds(deps.db, req.user!.id);
    if (query.repository !== undefined) {
      if (!repositoryIds.includes(query.repository)) throw notFound("Repository not found");
      repositoryIds = [query.repository];
    }
    const rows = await listReviews(deps.db, {
      repositoryIds,
      status: query.status,
      before: query.before,
      limit: query.limit + 1
    });
    const reviews = rows.slice(0, query.limit);
    res.json({ reviews, nextCursor: rows.length > query.limit ? reviews.at(-1)!.id : null });
  });

  router.get("/stats", async (req, res) => {
    const repositoryIds = await listAccessibleRepositoryIds(deps.db, req.user!.id);
    const counts = Object.fromEntries(REVIEW_STATUSES.map((status) => [status, 0]));
    for (const row of await reviewStats(deps.db, repositoryIds)) counts[row.status] = row.count;
    res.json({ counts });
  });

  router.get("/:id", async (req, res) => {
    const id = idParam.parse(req.params.id);
    const review = await getReview(deps.db, id);
    const allowed = review && (await listAccessibleRepositoryIds(deps.db, req.user!.id)).includes(review.repository_id);
    if (!review || !allowed) throw notFound("Review not found");
    res.json({ review, findings: await getFindings(deps.db, id) });
  });

  router.post("/:id/retry", async (req, res) => {
    const id = idParam.parse(req.params.id);
    const review = await getReview(deps.db, id);
    const allowed = review && (await listAccessibleRepositoryIds(deps.db, req.user!.id)).includes(review.repository_id);
    if (!review || !allowed) throw notFound("Review not found");
    if (!(await requeueFailedReview(deps.db, id))) throw new HttpError(409, "Only failed reviews can be retried");
    deps.onReviewQueued();
    res.status(202).json({ review: await getReview(deps.db, id) });
  });

  return router;
};
