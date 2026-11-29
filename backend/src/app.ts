import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { ZodError } from "zod";
import type { AppDeps } from "./deps.js";
import { HttpError } from "./errors.js";
import { authRoutes } from "./routes/auth.js";
import { playgroundRoutes } from "./routes/playground.js";
import { publicRoutes } from "./routes/public.js";
import { repoRoutes } from "./routes/repos.js";
import { reviewRoutes } from "./routes/reviews.js";
import { webhookRoutes } from "./routes/webhooks.js";

export const createApp = (deps: AppDeps) => {
  const app = express();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());

  app.use("/api/webhooks", webhookRoutes(deps));

  app.use(cors({ origin: deps.config.FRONTEND_URL }));
  app.use(express.json({ limit: "100kb" }));
  app.use(
    "/api",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { message: "Too many requests, please slow down." }
    })
  );

  app.use("/api", publicRoutes(deps));
  app.use("/api/auth", authRoutes(deps));
  app.use("/api/repos", repoRoutes(deps));
  app.use("/api/reviews", reviewRoutes(deps));
  app.use("/api/playground", playgroundRoutes(deps));

  app.use((_req, res) => {
    res.status(404).json({ message: "Route not found" });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ message: error.message });
      return;
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const field = issue?.path.join(".");
      res.status(400).json({ message: field ? `${field}: ${issue!.message}` : (issue?.message ?? "Invalid request") });
      return;
    }
    if ((error as { type?: string }).type === "entity.parse.failed") {
      res.status(400).json({ message: "Request body is not valid JSON" });
      return;
    }
    if ((error as { type?: string }).type === "entity.too.large") {
      res.status(413).json({ message: "Request body is too large" });
      return;
    }
    deps.logger.error("Unhandled error", error);
    res.status(500).json({ message: "Something went wrong" });
  });

  return app;
};
