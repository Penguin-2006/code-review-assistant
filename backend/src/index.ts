import "dotenv/config";
import { createApp } from "./app.js";
import { createGitHubOAuth } from "./auth/oauth.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";
import { createGitHubClient } from "./github/client.js";
import { logger } from "./logger.js";
import { createGroqAi } from "./review/ai.js";
import { reconcile } from "./review/reconcile.js";
import { startWorker } from "./review/worker.js";

const RECONCILE_EVERY_MS = 15 * 60 * 1000;

const main = async () => {
  const config = loadConfig();
  const db = createPool(config.DATABASE_URL);

  const applied = await migrate(db);
  if (applied.length) logger.info(`Applied migrations: ${applied.join(", ")}`);

  const github = createGitHubClient({ appId: config.GITHUB_APP_ID, privateKey: config.GITHUB_PRIVATE_KEY });
  const ai = createGroqAi({ apiKey: config.GROQ_API_KEY, model: config.GROQ_MODEL });
  const worker = startWorker({ db, github, ai, logger });

  const runReconcile = () =>
    reconcile({ db, github, logger })
      .then((queued) => {
        if (queued) worker.notify();
      })
      .catch((error) => logger.error("Reconcile failed", error));

  const app = createApp({
    config,
    db,
    github,
    ai,
    logger,
    oauth: createGitHubOAuth({ clientId: config.GITHUB_CLIENT_ID, clientSecret: config.GITHUB_CLIENT_SECRET }),
    onReviewQueued: worker.notify,
    onInstalled: () => void runReconcile()
  });

  const server = app.listen(config.PORT, () => logger.info(`Server listening on port ${config.PORT}`));

  void runReconcile();
  const reconcileTimer = setInterval(() => void runReconcile(), RECONCILE_EVERY_MS);

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    clearInterval(reconcileTimer);
    server.close();
    await worker.stop();
    await db.end();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
};

main().catch((error) => {
  logger.error("Failed to start", error);
  process.exit(1);
});
