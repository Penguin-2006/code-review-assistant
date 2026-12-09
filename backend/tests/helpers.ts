import { afterAll, beforeAll, beforeEach } from "vitest";
import { createApp } from "../src/app.js";
import type { GitHubOAuth } from "../src/auth/oauth.js";
import { signSession } from "../src/auth/session.js";
import { migrate } from "../src/db/migrate.js";
import { createPool, type Db } from "../src/db/pool.js";
import { upsertInstallation, upsertRepository } from "../src/db/repositories.js";
import { enqueueReview } from "../src/db/reviews.js";
import { replaceUserRepositories, upsertUser } from "../src/db/users.js";
import type { AppDeps } from "../src/deps.js";
import { GitHubApiError, type CreateReviewInput, type GitHubClient, type PullRequestFile, type PullRequestInfo } from "../src/github/client.js";
import { signPayload } from "../src/github/signature.js";
import { logger } from "../src/logger.js";
import type { DiffResult, ReviewAi, SnippetResult } from "../src/review/ai.js";

export const JWT_SECRET = "test-jwt-secret-0123456789";
export const WEBHOOK_SECRET = "test-webhook-secret-0123456789";

export const useDb = (): { db: () => Db } => {
  let db: Db;
  beforeAll(async () => {
    db = createPool(process.env.TEST_DATABASE_URL!);
    await migrate(db);
  });
  beforeEach(async () => {
    await db.query(
      "TRUNCATE installations, repositories, users, user_repositories, reviews, findings, snippet_reviews RESTART IDENTITY CASCADE"
    );
  });
  afterAll(async () => {
    await db.end();
  });
  return { db: () => db };
};

export interface FakeGitHub extends GitHubClient {
  pulls: Map<string, PullRequestInfo>;
  files: Map<string, PullRequestFile[]>;
  posted: CreateReviewInput[];
  failNextReview?: GitHubApiError;
  failPullRequest?: GitHubApiError;
}

export const pr = (overrides: Partial<PullRequestInfo> = {}): PullRequestInfo => ({
  number: 1,
  title: "Add login",
  html_url: "https://github.com/acme/app/pull/1",
  state: "open",
  draft: false,
  head_sha: "sha1",
  author: "octocat",
  ...overrides
});

export const fakeGitHub = (): FakeGitHub => {
  const fake: FakeGitHub = {
    pulls: new Map(),
    files: new Map(),
    posted: [],
    getPullRequest: async (_installationId, owner, repo, number) => {
      if (fake.failPullRequest) throw fake.failPullRequest;
      const found = fake.pulls.get(`${owner}/${repo}#${number}`);
      if (!found) throw new GitHubApiError("Not Found", 404);
      return found;
    },
    listPullRequestFiles: async (_installationId, owner, repo, number) => fake.files.get(`${owner}/${repo}#${number}`) ?? [],
    listOpenPullRequests: async (_installationId, owner, repo) =>
      [...fake.pulls.entries()].filter(([key, value]) => key.startsWith(`${owner}/${repo}#`) && value.state === "open").map(([, value]) => value),
    createReview: async (input) => {
      if (fake.failNextReview) {
        const error = fake.failNextReview;
        fake.failNextReview = undefined;
        throw error;
      }
      fake.posted.push(input);
      return { id: 9000 + fake.posted.length };
    }
  };
  return fake;
};

export interface FakeAi extends ReviewAi {
  diffResult: DiffResult | Error;
  snippetResult: SnippetResult | Error;
  calls: number;
}

export const fakeAi = (): FakeAi => {
  const fake: FakeAi = {
    diffResult: { summary: "Looks reasonable.", findings: [] },
    snippetResult: { summary: "Fine.", findings: [] },
    calls: 0,
    reviewDiff: async () => {
      fake.calls += 1;
      if (fake.diffResult instanceof Error) throw fake.diffResult;
      return fake.diffResult;
    },
    reviewSnippet: async () => {
      fake.calls += 1;
      if (fake.snippetResult instanceof Error) throw fake.snippetResult;
      return fake.snippetResult;
    }
  };
  return fake;
};

export const fakeOAuth = (
  user = { id: 501, login: "octocat", avatar_url: null as string | null },
  repositories = [{ id: 1000, canWrite: true }]
): GitHubOAuth & { codes: string[] } => {
  const codes: string[] = [];
  return {
    codes,
    authorizeUrl: (state, redirectUri) => `https://github.com/login/oauth/authorize?state=${state}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    exchangeCode: async (code) => {
      codes.push(code);
      if (code === "bad") throw new Error("bad_verification_code");
      return "gho_token";
    },
    getUser: async () => user,
    listAccessibleRepositories: async () => repositories
  };
};

export const buildApp = (db: Db, overrides: Partial<AppDeps> = {}) => {
  const github = fakeGitHub();
  const ai = fakeAi();
  const events = { queued: 0, installed: 0 };
  const deps: AppDeps = {
    config: {
      NODE_ENV: "test",
      JWT_SECRET,
      FRONTEND_URL: "http://localhost:5173",
      SERVER_URL: undefined,
      GITHUB_APP_SLUG: "test-review-bot",
      GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
      DEMO_REPOSITORY: "acme/demo"
    },
    db,
    github,
    ai,
    oauth: fakeOAuth(),
    logger,
    onReviewQueued: () => {
      events.queued += 1;
    },
    onInstalled: () => {
      events.installed += 1;
    },
    ...overrides
  };
  return { app: createApp(deps), github, ai, events, deps };
};

export const seedRepo = async (
  db: Db,
  options: { installationId?: number; repoId?: number; fullName?: string; private?: boolean } = {}
) => {
  const installationId = options.installationId ?? 100;
  const repoId = options.repoId ?? 1000;
  const fullName = options.fullName ?? "acme/app";
  await upsertInstallation(db, { id: installationId, account_login: fullName.split("/")[0]!, account_type: "Organization" });
  await upsertRepository(db, { id: repoId, installation_id: installationId, full_name: fullName, private: options.private ?? false });
  return { installationId, repoId, fullName };
};

export const seedUser = async (
  db: Db,
  options: { id?: number; login?: string; installations?: number[]; readOnly?: boolean } = {}
) => {
  const user = await upsertUser(db, { id: options.id ?? 501, login: options.login ?? "octocat", avatar_url: null });
  const { rows } = await db.query<{ id: number }>("SELECT id FROM repositories WHERE installation_id = ANY($1::bigint[])", [
    options.installations ?? [100]
  ]);
  await replaceUserRepositories(db, user.id, rows.map((row) => ({ id: row.id, canWrite: !options.readOnly })));
  return { user, token: signSession(JWT_SECRET, user), auth: `Bearer ${signSession(JWT_SECRET, user)}` };
};

export const queueReview = (db: Db, overrides: Partial<Parameters<typeof enqueueReview>[1]> = {}) =>
  enqueueReview(db, {
    repository_id: 1000,
    pr_number: 1,
    pr_title: "Add login",
    pr_url: "https://github.com/acme/app/pull/1",
    pr_author: "octocat",
    head_sha: "sha1",
    ...overrides
  });

export const webhookHeaders = (event: string, body: string) => ({
  "Content-Type": "application/json",
  "X-GitHub-Event": event,
  "X-GitHub-Delivery": "test-delivery",
  "X-Hub-Signature-256": signPayload(WEBHOOK_SECRET, body)
});

export const SAMPLE_PATCH = [
  "@@ -1,3 +1,5 @@",
  " const express = require('express');",
  "-const app = express();",
  "+const app = express();",
  "+const password = 'hunter2';",
  "+app.get('/user', (req, res) => res.send(db.query('SELECT * FROM users WHERE id=' + req.query.id)));",
  " module.exports = app;"
].join("\n");
