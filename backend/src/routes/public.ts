import { Router } from "express";
import { getRepositoryByFullName } from "../db/repositories.js";
import { getFindings, getReview, listReviews } from "../db/reviews.js";
import type { AppDeps } from "../deps.js";
import { notFound } from "../errors.js";
import { idParam } from "./repos.js";

export const publicRoutes = (deps: AppDeps): Router => {
  const router = Router();
  const slug = deps.config.GITHUB_APP_SLUG;

  router.get("/health", async (_req, res) => {
    await deps.db.query("SELECT 1");
    res.json({ status: "ok" });
  });

  router.get("/meta", (_req, res) => {
    res.json({
      appUrl: `https://github.com/apps/${slug}`,
      installUrl: `https://github.com/apps/${slug}/installations/new`,
      demoRepository: deps.config.DEMO_REPOSITORY ?? null
    });
  });

  const demoRepository = async () => {
    if (!deps.config.DEMO_REPOSITORY) return null;
    const repo = await getRepositoryByFullName(deps.db, deps.config.DEMO_REPOSITORY);
    return repo && !repo.private ? repo : null;
  };

  router.get("/demo/reviews", async (_req, res) => {
    const repo = await demoRepository();
    if (!repo) {
      res.json({ repository: null, reviews: [] });
      return;
    }
    const reviews = await listReviews(deps.db, { repositoryIds: [repo.id], status: "completed", limit: 20 });
    res.json({ repository: repo.full_name, reviews });
  });

  router.get("/demo/reviews/:id", async (req, res) => {
    const id = idParam.parse(req.params.id);
    const repo = await demoRepository();
    const review = repo ? await getReview(deps.db, id) : null;
    if (!repo || !review || review.repository_id !== repo.id) throw notFound("Review not found");
    res.json({ review, findings: await getFindings(deps.db, id) });
  });

  return router;
};
