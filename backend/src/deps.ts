import type { Config } from "./config.js";
import type { Db } from "./db/pool.js";
import type { GitHubClient } from "./github/client.js";
import type { GitHubOAuth } from "./auth/oauth.js";
import type { Logger } from "./logger.js";
import type { ReviewAi } from "./review/ai.js";

export interface AppDeps {
  config: Pick<
    Config,
    "NODE_ENV" | "JWT_SECRET" | "FRONTEND_URL" | "SERVER_URL" | "GITHUB_APP_SLUG" | "GITHUB_WEBHOOK_SECRET" | "DEMO_REPOSITORY"
  >;
  db: Db;
  github: GitHubClient;
  oauth: GitHubOAuth;
  ai: ReviewAi;
  logger: Logger;
  onReviewQueued: () => void;
  onInstalled: () => void;
}
