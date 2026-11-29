import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requireAuth } from "../auth/session.js";
import { createSnippetReview, listSnippetReviews } from "../db/snippets.js";
import type { AppDeps } from "../deps.js";
import { HttpError } from "../errors.js";
import { AiError } from "../review/ai.js";

export const LANGUAGES = [
  "javascript", "typescript", "python", "java", "c", "cpp", "csharp", "go", "rust", "php", "ruby", "kotlin", "swift", "sql"
] as const;

const snippetSchema = z.object({
  language: z.enum(LANGUAGES),
  code: z
    .string()
    .max(20000, "Code must be at most 20,000 characters")
    .refine((code) => code.trim().length > 0, "Paste some code to review")
});

export const playgroundRoutes = (deps: AppDeps): Router => {
  const router = Router();
  router.use(requireAuth(deps.config.JWT_SECRET));

  const limiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 10,
    keyGenerator: (req) => `user:${req.user!.id}`,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "You've reached the limit of 10 reviews per 10 minutes. Try again shortly." }
  });

  router.post("/", limiter, async (req, res) => {
    const input = snippetSchema.parse(req.body);
    let result;
    try {
      result = await deps.ai.reviewSnippet(input);
    } catch (error) {
      deps.logger.error("Playground review failed", error);
      throw new HttpError(502, error instanceof AiError ? "The AI gave an unusable answer. Please try again." : "The AI service is unavailable. Please try again.");
    }
    const snippet = await createSnippetReview(deps.db, { user_id: req.user!.id, ...input, result });
    res.status(201).json({ snippet });
  });

  router.get("/history", async (req, res) => {
    res.json({ snippets: await listSnippetReviews(deps.db, req.user!.id) });
  });

  return router;
};
