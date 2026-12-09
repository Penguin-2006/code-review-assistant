import request from "supertest";
import { describe, expect, it } from "vitest";
import { signSession } from "../src/auth/session.js";
import { completeReview } from "../src/db/reviews.js";
import { replaceUserRepositories, upsertUser } from "../src/db/users.js";
import { AiError } from "../src/review/ai.js";
import { buildApp, fakeOAuth, JWT_SECRET, queueReview, seedRepo, seedUser, useDb } from "./helpers.js";

const { db } = useDb();

describe("public routes", () => {
  it("reports health and app links", async () => {
    const { app } = buildApp(db());
    expect((await request(app).get("/api/health").expect(200)).body).toEqual({ status: "ok" });
    expect((await request(app).get("/api/meta").expect(200)).body).toEqual({
      appUrl: "https://github.com/apps/test-review-bot",
      installUrl: "https://github.com/apps/test-review-bot/installations/new",
      demoRepository: "acme/demo"
    });
    await request(app).get("/api/nope").expect(404);
  });

  it("shows completed reviews of the public demo repository only", async () => {
    const { app } = buildApp(db());
    expect((await request(app).get("/api/demo/reviews").expect(200)).body).toEqual({ repository: null, reviews: [] });

    await seedRepo(db(), { repoId: 2000, fullName: "acme/demo" });
    await seedRepo(db());
    const demoId = (await queueReview(db(), { repository_id: 2000 }))!;
    const otherId = (await queueReview(db()))!;
    await queueReview(db(), { repository_id: 2000, pr_number: 2, head_sha: "q" });
    await completeReview(db(), demoId, { summary: "Nice", files_reviewed: 1, github_review_id: 1, findings: [{ path: "a", line: 1, severity: "low", category: "style", message: "m" }] });

    const list = (await request(app).get("/api/demo/reviews").expect(200)).body;
    expect(list.repository).toBe("acme/demo");
    expect(list.reviews.map((r: { id: number }) => r.id)).toEqual([demoId]);
    expect((await request(app).get(`/api/demo/reviews/${demoId}`).expect(200)).body.findings).toHaveLength(1);
    await request(app).get(`/api/demo/reviews/${otherId}`).expect(404);

    await db().query("UPDATE repositories SET private = true WHERE id = 2000");
    expect((await request(app).get("/api/demo/reviews").expect(200)).body.repository).toBeNull();
  });
});

describe("GitHub sign-in", () => {
  const start = async (app: Parameters<typeof request>[0]) => {
    const res = await request(app).get("/api/auth/github").expect(302);
    const cookie = res.headers["set-cookie"]![0]!;
    const state = new URL(res.headers.location!).searchParams.get("state")!;
    expect(cookie).toMatch(/^oauth_state=[a-f0-9]{32};.*HttpOnly/);
    expect(cookie).toContain(`oauth_state=${state}`);
    return { cookie: cookie.split(";")[0]!, state };
  };

  it("signs the user in and records which repositories they can see", async () => {
    const { app } = buildApp(db(), {
      oauth: fakeOAuth({ id: 501, login: "octocat", avatar_url: "https://a/x.png" }, [
        { id: 1000, canWrite: false },
        { id: 9999, canWrite: true }
      ])
    });
    await seedRepo(db());
    const { cookie, state } = await start(app);
    const res = await request(app).get(`/api/auth/github/callback?code=good&state=${state}`).set("Cookie", cookie).expect(302);
    const location = new URL(res.headers.location!);
    expect(location.origin + location.pathname).toBe("http://localhost:5173/auth/callback");
    const token = new URLSearchParams(location.hash.slice(1)).get("token")!;

    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`).expect(200);
    expect(me.body.user).toEqual({ id: 501, login: "octocat", avatar_url: "https://a/x.png" });
    const { rows } = await db().query("SELECT repository_id, can_write FROM user_repositories");
    expect(rows).toEqual([{ repository_id: 1000, can_write: false }]);
  });

  it("refuses a callback whose state doesn't match the cookie", async () => {
    const { app, deps } = buildApp(db());
    const { cookie } = await start(app);
    const res = await request(app).get("/api/auth/github/callback?code=good&state=forged").set("Cookie", cookie).expect(302);
    expect(res.headers.location).toContain("#error=");
    await request(app).get("/api/auth/github/callback?code=good&state=abc").expect(302);
    expect((deps.oauth as ReturnType<typeof fakeOAuth>).codes).toEqual([]);
  });

  it("sends the user back with an error when GitHub fails or they cancel", async () => {
    const { app } = buildApp(db());
    const first = await start(app);
    const failed = await request(app).get(`/api/auth/github/callback?code=bad&state=${first.state}`).set("Cookie", first.cookie).expect(302);
    expect(failed.headers.location).toContain("#error=Could+not+sign+in");
    const second = await start(app);
    const cancelled = await request(app).get(`/api/auth/github/callback?error=access_denied&state=${second.state}`).set("Cookie", second.cookie).expect(302);
    expect(cancelled.headers.location).toContain("cancelled");
  });

  it("rejects missing, invalid and expired tokens", async () => {
    const { app } = buildApp(db());
    await request(app).get("/api/auth/me").expect(401);
    await request(app).get("/api/auth/me").set("Authorization", "Bearer nope").expect(401);
    const expired = signSession(JWT_SECRET, { id: 1, login: "x" }).replace(/\..*/, ".eyJleHAiOjF9.x");
    await request(app).get("/api/repos").set("Authorization", `Bearer ${expired}`).expect(401);
  });
});

describe("repositories and settings", () => {
  it("lists only repositories in the user's installations", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    await seedRepo(db(), { installationId: 200, repoId: 2000, fullName: "someone/else" });
    const { auth } = await seedUser(db());
    await queueReview(db());
    const res = await request(app).get("/api/repos").set("Authorization", auth).expect(200);
    expect(res.body.repositories).toHaveLength(1);
    expect(res.body.repositories[0]).toMatchObject({ full_name: "acme/app", account_login: "acme", review_count: 1 });
  });

  it("updates settings, validates input and hides other people's repositories", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    await seedRepo(db(), { installationId: 200, repoId: 2000, fullName: "someone/else" });
    const { auth } = await seedUser(db());

    const res = await request(app).patch("/api/repos/1000").set("Authorization", auth).send({ min_severity: "high", ignore_paths: [" docs/** ", "", "docs/**"] }).expect(200);
    expect(res.body.repository).toMatchObject({ enabled: true, min_severity: "high", ignore_paths: ["docs/**"] });

    await request(app).patch("/api/repos/1000").set("Authorization", auth).send({ min_severity: "critical" }).expect(400);
    await request(app).patch("/api/repos/1000").set("Authorization", auth).send({ owner: "me" }).expect(400);
    await request(app).patch("/api/repos/2000").set("Authorization", auth).send({ enabled: false }).expect(404);
    await request(app).patch("/api/repos/abc").set("Authorization", auth).send({ enabled: false }).expect(400);
  });

  it("shows only the repositories a user can access, and lets only writers change settings", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    await seedRepo(db(), { repoId: 1001, fullName: "acme/secret" });
    await queueReview(db(), { repository_id: 1001, pr_url: "https://github.com/acme/secret/pull/1" });
    await upsertUser(db(), { id: 600, login: "reader", avatar_url: null });
    await replaceUserRepositories(db(), 600, [{ id: 1000, canWrite: false }]);
    const reader = `Bearer ${signSession(JWT_SECRET, { id: 600, login: "reader" })}`;

    const repos = (await request(app).get("/api/repos").set("Authorization", reader).expect(200)).body.repositories;
    expect(repos.map((r: { full_name: string }) => r.full_name)).toEqual(["acme/app"]);
    expect(repos[0].can_write).toBe(false);
    expect((await request(app).get("/api/reviews").set("Authorization", reader).expect(200)).body.reviews).toEqual([]);
    await request(app).patch("/api/repos/1000").set("Authorization", reader).send({ enabled: false }).expect(403);
    await request(app).patch("/api/repos/1001").set("Authorization", reader).send({ enabled: false }).expect(404);
  });
});

describe("reviews", () => {
  it("pages through reviews newest first and filters by repository and status", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    await seedRepo(db(), { repoId: 1001, fullName: "acme/api" });
    const { auth } = await seedUser(db());
    for (let i = 1; i <= 5; i += 1) await queueReview(db(), { pr_number: i, head_sha: `s${i}` });
    await queueReview(db(), { repository_id: 1001 });

    const page1 = (await request(app).get("/api/reviews?limit=4").set("Authorization", auth).expect(200)).body;
    expect(page1.reviews.map((r: { id: number }) => r.id)).toEqual([6, 5, 4, 3]);
    expect(page1.nextCursor).toBe(3);
    const page2 = (await request(app).get(`/api/reviews?limit=4&before=${page1.nextCursor}`).set("Authorization", auth).expect(200)).body;
    expect(page2.reviews.map((r: { id: number }) => r.id)).toEqual([2, 1]);
    expect(page2.nextCursor).toBeNull();

    const filtered = (await request(app).get("/api/reviews?repository=1001").set("Authorization", auth).expect(200)).body;
    expect(filtered.reviews.map((r: { full_name: string }) => r.full_name)).toEqual(["acme/api"]);
    expect((await request(app).get("/api/reviews?status=completed").set("Authorization", auth).expect(200)).body.reviews).toEqual([]);
    await request(app).get("/api/reviews?status=bogus").set("Authorization", auth).expect(400);
    await request(app).get("/api/reviews?repository=9999").set("Authorization", auth).expect(404);

    const stats = (await request(app).get("/api/reviews/stats").set("Authorization", auth).expect(200)).body;
    expect(stats.counts).toEqual({ queued: 6, running: 0, completed: 0, failed: 0, skipped: 0 });
  });

  it("shows a review with its findings only to users who can see the repository", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    const { auth } = await seedUser(db());
    const { auth: strangerAuth } = await seedUser(db(), { id: 777, login: "stranger", installations: [] });
    const id = (await queueReview(db()))!;
    await completeReview(db(), id, {
      summary: "ok",
      files_reviewed: 1,
      github_review_id: 1,
      findings: [
        { path: "a.js", line: 3, severity: "low", category: "style", message: "low one" },
        { path: "a.js", line: 1, severity: "high", category: "bug", message: "high one" }
      ]
    });
    const res = (await request(app).get(`/api/reviews/${id}`).set("Authorization", auth).expect(200)).body;
    expect(res.review).toMatchObject({ id, full_name: "acme/app", status: "completed" });
    expect(res.findings.map((f: { message: string }) => f.message)).toEqual(["high one", "low one"]);
    await request(app).get(`/api/reviews/${id}`).set("Authorization", strangerAuth).expect(404);
    await request(app).get("/api/reviews/999").set("Authorization", auth).expect(404);
  });

  it("re-queues failed reviews only", async () => {
    const { app, events } = buildApp(db());
    await seedRepo(db());
    const { auth } = await seedUser(db());
    const id = (await queueReview(db()))!;
    await request(app).post(`/api/reviews/${id}/retry`).set("Authorization", auth).expect(409);
    await db().query("UPDATE reviews SET status = 'failed', attempts = 3, error = 'x' WHERE id = $1", [id]);
    const res = await request(app).post(`/api/reviews/${id}/retry`).set("Authorization", auth).expect(202);
    expect(res.body.review).toMatchObject({ status: "queued", attempts: 0, error: null });
    expect(events.queued).toBe(1);
  });
});

describe("playground", () => {
  it("reviews pasted code and keeps a history", async () => {
    const { app, ai } = buildApp(db());
    const { auth } = await seedUser(db(), { installations: [] });
    ai.snippetResult = { summary: "Uses eval.", findings: [{ line: 1, severity: "high", category: "security", message: "Avoid eval", suggestion: "Use JSON.parse" }] };
    const res = await request(app).post("/api/playground").set("Authorization", auth).send({ language: "javascript", code: "eval(input)" }).expect(201);
    expect(res.body.snippet).toMatchObject({ language: "javascript", summary: "Uses eval.", findings: [{ line: 1, message: "Avoid eval" }] });
    const history = (await request(app).get("/api/playground/history").set("Authorization", auth).expect(200)).body.snippets;
    expect(history).toHaveLength(1);
  });

  it("validates input and reports AI failures", async () => {
    const { app, ai } = buildApp(db());
    const { auth } = await seedUser(db(), { installations: [] });
    await request(app).post("/api/playground").send({ language: "javascript", code: "x" }).expect(401);
    expect((await request(app).post("/api/playground").set("Authorization", auth).send({ language: "javascript", code: "   " }).expect(400)).body.message).toContain("Paste some code");
    await request(app).post("/api/playground").set("Authorization", auth).send({ language: "brainfuck", code: "+" }).expect(400);
    await request(app).post("/api/playground").set("Authorization", auth).send({ language: "python", code: "x".repeat(20001) }).expect(400);
    await request(app).post("/api/playground").set("Authorization", auth).set("Content-Type", "application/json").send("{bad json").expect(400);
    ai.snippetResult = new AiError("bad");
    expect((await request(app).post("/api/playground").set("Authorization", auth).send({ language: "python", code: "x" }).expect(502)).body.message).toContain("unusable");
  });

  it("limits each user to 10 reviews per 10 minutes", async () => {
    const { app } = buildApp(db());
    const { auth } = await seedUser(db(), { installations: [] });
    for (let i = 0; i < 10; i += 1) await request(app).post("/api/playground").set("Authorization", auth).send({ language: "go", code: "x" }).expect(201);
    await request(app).post("/api/playground").set("Authorization", auth).send({ language: "go", code: "x" }).expect(429);
    const other = await seedUser(db(), { id: 888, login: "other", installations: [] });
    await request(app).post("/api/playground").set("Authorization", other.auth).send({ language: "go", code: "x" }).expect(201);
  });
});
