import { describe, expect, it } from "vitest";
import { setInstallationSuspended, updateRepositorySettings } from "../src/db/repositories.js";
import { claimNextReview, getFindings, getReview } from "../src/db/reviews.js";
import { GitHubApiError } from "../src/github/client.js";
import { logger } from "../src/logger.js";
import { AiError } from "../src/review/ai.js";
import { reconcile } from "../src/review/reconcile.js";
import { drainQueue, startWorker } from "../src/review/worker.js";
import { fakeAi, fakeGitHub, pr, queueReview, SAMPLE_PATCH, seedRepo, useDb } from "./helpers.js";

const { db } = useDb();

const setup = async () => {
  await seedRepo(db());
  const github = fakeGitHub();
  const ai = fakeAi();
  github.pulls.set("acme/app#1", pr());
  github.files.set("acme/app#1", [
    { filename: "app.js", status: "modified", additions: 3, deletions: 1, patch: SAMPLE_PATCH },
    { filename: "package-lock.json", status: "modified", additions: 10, deletions: 2, patch: "@@ -1 +1 @@\n+x" }
  ]);
  ai.diffResult = {
    summary: "Adds a user endpoint with a SQL injection.",
    findings: [
      { path: "app.js", line: 4, severity: "high", category: "security", message: "SQL injection", suggestion: "Use a parameterised query" },
      { path: "app.js", line: 3, severity: "medium", category: "security", message: "Hard-coded password", suggestion: null },
      { path: "app.js", line: 42, severity: "high", category: "bug", message: "Hallucinated line", suggestion: null },
      { path: "app.js", line: 2, severity: "low", category: "style", message: "Minor", suggestion: null }
    ]
  };
  const id = (await queueReview(db()))!;
  return { github, ai, id, deps: { db: db(), github, ai, logger } };
};

describe("processing a review", () => {
  it("posts one GitHub review with inline comments on valid lines and saves the findings", async () => {
    const { github, id, deps } = await setup();
    expect(await drainQueue(deps)).toBe(1);

    expect(github.posted).toHaveLength(1);
    const posted = github.posted[0]!;
    expect(posted).toMatchObject({ installationId: 100, owner: "acme", repo: "app", pullNumber: 1, commitSha: "sha1" });
    expect(posted.comments.map((c) => c.line)).toEqual([4, 3, 2]);
    expect(posted.comments[0]!.body).toContain("SQL injection");
    expect(posted.body).toContain("Adds a user endpoint");
    expect(posted.body).toContain("`package-lock.json`: ignored path");

    const review = (await getReview(db(), id))!;
    expect(review).toMatchObject({ status: "completed", files_reviewed: 1, github_review_id: 9001 });
    expect((await getFindings(db(), id)).map((f) => f.severity)).toEqual(["high", "medium", "low"]);
  });

  it("respects the repository's minimum severity and ignore list", async () => {
    const { github, deps } = await setup();
    await updateRepositorySettings(db(), 1000, { enabled: true, min_severity: "high", ignore_paths: [] });
    await drainQueue(deps);
    expect(github.posted[0]!.comments.map((c) => c.line)).toEqual([4]);
  });

  it("falls back to a summary-only review when GitHub rejects the comment positions", async () => {
    const { github, id, deps } = await setup();
    github.failNextReview = new GitHubApiError("Unprocessable Entity", 422);
    await drainQueue(deps);
    expect(github.posted).toHaveLength(1);
    expect(github.posted[0]!.comments).toEqual([]);
    expect(github.posted[0]!.body).toContain("### Findings");
    expect(github.posted[0]!.body).toContain("`app.js:4`");
    expect((await getReview(db(), id))!.status).toBe("completed");
  });

  it.each([
    ["the pull request was closed", async (g: ReturnType<typeof fakeGitHub>) => g.pulls.set("acme/app#1", pr({ state: "closed" })), "closed"],
    ["a newer commit was pushed", async (g: ReturnType<typeof fakeGitHub>) => g.pulls.set("acme/app#1", pr({ head_sha: "sha2" })), "Superseded"],
    ["only ignored files changed", async (g: ReturnType<typeof fakeGitHub>) => g.files.set("acme/app#1", [{ filename: "yarn.lock", status: "modified", additions: 1, deletions: 0, patch: "@@ -1 +1 @@\n+x" }]), "No reviewable"],
    ["reviews are turned off", async () => updateRepositorySettings(db(), 1000, { enabled: false, min_severity: "low", ignore_paths: [] }), "turned off"],
    ["the installation is suspended", async () => setInstallationSuspended(db(), 100, true), "suspended"]
  ])("skips without calling the AI when %s", async (_name, arrange, reason) => {
    const { github, ai, id, deps } = await setup();
    await arrange(github);
    await drainQueue(deps);
    const review = (await getReview(db(), id))!;
    expect(review.status).toBe("skipped");
    expect(review.error).toContain(reason);
    expect(ai.calls).toBe(0);
    expect(github.posted).toHaveLength(0);
  });

  it("retries later when the AI fails", async () => {
    const { ai, id, deps } = await setup();
    ai.diffResult = new AiError("bad JSON");
    await drainQueue(deps);
    const review = (await getReview(db(), id))!;
    expect(review).toMatchObject({ status: "queued", attempts: 1, error: "bad JSON" });
  });

  it("gives up immediately when GitHub says the pull request is gone", async () => {
    const { github, id, deps } = await setup();
    github.failPullRequest = new GitHubApiError("Not Found", 404);
    await drainQueue(deps);
    expect((await getReview(db(), id))!.status).toBe("skipped");
  });

  it("runs in the background and stops cleanly", async () => {
    const { github, deps } = await setup();
    const worker = startWorker(deps, { intervalMs: 50 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await worker.stop();
    expect(github.posted).toHaveLength(1);
    expect(await claimNextReview(db())).toBeNull();
  });
});

describe("reconcile", () => {
  it("queues open, non-draft pull requests whose latest commit hasn't been reviewed", async () => {
    await seedRepo(db());
    const github = fakeGitHub();
    github.pulls.set("acme/app#1", pr({ number: 1, head_sha: "sha1" }));
    github.pulls.set("acme/app#2", pr({ number: 2, head_sha: "x", draft: true }));
    github.pulls.set("acme/app#3", pr({ number: 3, head_sha: "y", state: "closed" }));
    await queueReview(db(), { pr_number: 1, head_sha: "sha1" });
    github.pulls.set("acme/app#4", pr({ number: 4, head_sha: "z" }));

    expect(await reconcile({ db: db(), github, logger })).toBe(1);
    const { rows } = await db().query("SELECT pr_number FROM reviews ORDER BY pr_number");
    expect(rows.map((r) => r.pr_number)).toEqual([1, 4]);
  });
});
