import request from "supertest";
import { describe, expect, it } from "vitest";
import { getRepository } from "../src/db/repositories.js";
import { signPayload } from "../src/github/signature.js";
import { buildApp, seedRepo, useDb, webhookHeaders } from "./helpers.js";

const { db } = useDb();

const send = (app: Parameters<typeof request>[0], event: string, payload: object) => {
  const body = JSON.stringify(payload);
  return request(app).post("/api/webhooks/github").set(webhookHeaders(event, body)).send(body);
};

const account = { login: "acme", type: "Organization" };
const repo = { id: 1000, full_name: "acme/app", private: false };
const pullRequestPayload = (overrides: Record<string, unknown> = {}, action = "opened") => ({
  action,
  installation: { id: 100 },
  repository: { ...repo, owner: account },
  pull_request: {
    number: 7,
    title: "Add search",
    html_url: "https://github.com/acme/app/pull/7",
    draft: false,
    state: "open",
    head: { sha: "abc123" },
    user: { login: "mona" },
    ...overrides
  }
});

describe("POST /api/webhooks/github", () => {
  it("rejects requests without a valid signature", async () => {
    const { app } = buildApp(db());
    const body = JSON.stringify({ zen: "hi" });
    await request(app).post("/api/webhooks/github").set({ "Content-Type": "application/json", "X-GitHub-Event": "ping" }).send(body).expect(401);
    await request(app)
      .post("/api/webhooks/github")
      .set({ "Content-Type": "application/json", "X-GitHub-Event": "ping", "X-Hub-Signature-256": signPayload("wrong-secret-0123456789", body) })
      .send(body)
      .expect(401);
  });

  it("answers ping and ignores unknown events", async () => {
    const { app } = buildApp(db());
    expect((await send(app, "ping", { zen: "hi" }).expect(202)).body.note).toBe("pong");
    expect((await send(app, "star", { action: "created" }).expect(202)).body.handled).toBe(false);
  });

  it("rejects payloads with an unexpected shape", async () => {
    const { app } = buildApp(db());
    await send(app, "pull_request", { action: "opened" }).expect(400);
  });

  it("records an installation and its repositories, then scans them", async () => {
    const { app, events } = buildApp(db());
    await send(app, "installation", { action: "created", installation: { id: 100, account }, repositories: [repo, { id: 1001, full_name: "acme/api", private: true }] }).expect(202);
    const { rows } = await db().query("SELECT id, full_name, enabled FROM repositories ORDER BY id");
    expect(rows).toEqual([
      { id: 1000, full_name: "acme/app", enabled: true },
      { id: 1001, full_name: "acme/api", enabled: true }
    ]);
    expect(events.installed).toBe(1);
  });

  it("handles suspend, repositories removed and uninstall", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    await send(app, "installation", { action: "suspend", installation: { id: 100, account } }).expect(202);
    expect((await db().query("SELECT suspended FROM installations")).rows[0].suspended).toBe(true);

    await send(app, "installation_repositories", { action: "removed", installation: { id: 100, account }, repositories_removed: [{ id: 1000 }] }).expect(202);
    expect(await getRepository(db(), 1000)).toBeNull();

    await send(app, "installation", { action: "deleted", installation: { id: 100, account } }).expect(202);
    expect((await db().query("SELECT COUNT(*)::int AS n FROM installations")).rows[0].n).toBe(0);
  });

  it("queues a review for a new pull request and wakes the worker", async () => {
    const { app, events } = buildApp(db());
    await seedRepo(db());
    const res = await send(app, "pull_request", pullRequestPayload()).expect(202);
    expect(res.body).toEqual({ handled: true, reviewId: 1 });
    expect(events.queued).toBe(1);
    const { rows } = await db().query("SELECT pr_number, pr_title, pr_author, head_sha, status FROM reviews");
    expect(rows).toEqual([{ pr_number: 7, pr_title: "Add search", pr_author: "mona", head_sha: "abc123", status: "queued" }]);
  });

  it("learns about the repository from the pull request if the installation event was missed", async () => {
    const { app } = buildApp(db());
    await send(app, "pull_request", pullRequestPayload()).expect(202);
    expect((await getRepository(db(), 1000))!.full_name).toBe("acme/app");
  });

  it("ignores duplicates, drafts, closed pull requests and unrelated actions", async () => {
    const { app, events } = buildApp(db());
    await seedRepo(db());
    await send(app, "pull_request", pullRequestPayload()).expect(202);
    expect((await send(app, "pull_request", pullRequestPayload()).expect(202)).body.note).toBe("commit already reviewed");
    expect((await send(app, "pull_request", pullRequestPayload({ draft: true, head: { sha: "d" } })).expect(202)).body.note).toBe("draft pull request");
    expect((await send(app, "pull_request", pullRequestPayload({ head: { sha: "e" } }, "labeled")).expect(202)).body.handled).toBe(false);
    expect((await send(app, "pull_request", pullRequestPayload({ head: { sha: "f" }, state: "closed" }, "synchronize")).expect(202)).body.handled).toBe(false);
    expect(events.queued).toBe(1);
  });

  it("reviews the new commit when a pull request is updated", async () => {
    const { app } = buildApp(db());
    await seedRepo(db());
    await send(app, "pull_request", pullRequestPayload()).expect(202);
    await send(app, "pull_request", pullRequestPayload({ head: { sha: "def456" } }, "synchronize")).expect(202);
    const { rows } = await db().query("SELECT head_sha, status FROM reviews ORDER BY id");
    expect(rows).toEqual([
      { head_sha: "abc123", status: "skipped" },
      { head_sha: "def456", status: "queued" }
    ]);
  });
});
