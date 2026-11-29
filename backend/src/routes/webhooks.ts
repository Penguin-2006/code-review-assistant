import express, { Router } from "express";
import { ZodError } from "zod";
import type { AppDeps } from "../deps.js";
import { verifySignature } from "../github/signature.js";
import { handleWebhook } from "../github/webhooks.js";

export const webhookRoutes = (deps: AppDeps): Router => {
  const router = Router();

  router.post("/github", express.raw({ type: "application/json", limit: "5mb" }), async (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifySignature(deps.config.GITHUB_WEBHOOK_SECRET, body, req.get("x-hub-signature-256"))) {
      res.status(401).json({ message: "Invalid signature" });
      return;
    }

    const event = req.get("x-github-event") ?? "";
    let payload: unknown;
    try {
      payload = JSON.parse(body.toString("utf8"));
    } catch {
      res.status(400).json({ message: "Body is not JSON" });
      return;
    }

    try {
      const outcome = await handleWebhook(
        { db: deps.db, logger: deps.logger, onQueued: deps.onReviewQueued, onInstalled: deps.onInstalled },
        event,
        payload
      );
      res.status(202).json(outcome);
    } catch (error) {
      if (error instanceof ZodError) {
        res.status(400).json({ message: "Unexpected payload shape" });
        return;
      }
      throw error;
    }
  });

  return router;
};
