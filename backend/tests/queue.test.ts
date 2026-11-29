import { describe, expect, it } from "vitest";
import { migrate } from "../src/db/migrate.js";
import { deleteInstallation } from "../src/db/repositories.js";
import { claimNextReview, completeReview, getReview, MAX_ATTEMPTS, recoverStaleReviews, retryOrFailReview } from "../src/db/reviews.js";
import { queueReview, seedRepo, useDb } from "./helpers.js";

const { db } = useDb();

describe("migrations", () => {
  it("are recorded and not applied twice", async () => {
    expect(await migrate(db())).toEqual([]);
    const { rows } = await db().query("SELECT version FROM schema_migrations");
    expect(rows.map((r) => r.version)).toContain("001_initial.sql");
  });
});

describe("review queue", () => {
  it("ignores a second webhook for the same commit", async () => {
    await seedRepo(db());
    expect(await queueReview(db())).toBe(1);
    expect(await queueReview(db())).toBeNull();
  });

  it("skips older queued reviews of the same pull request when a new commit arrives", async () => {
    await seedRepo(db());
    const first = (await queueReview(db(), { head_sha: "a" }))!;
    const other = (await queueReview(db(), { pr_number: 2, head_sha: "a" }))!;
    await queueReview(db(), { head_sha: "b" });
    expect((await getReview(db(), first))!.status).toBe("skipped");
    expect((await getReview(db(), other))!.status).toBe("queued");
  });

  it("gives each concurrent worker a different job (FOR UPDATE SKIP LOCKED)", async () => {
    await seedRepo(db());
    for (let i = 1; i <= 5; i += 1) await queueReview(db(), { pr_number: i, head_sha: `s${i}` });
    const claimed = await Promise.all(Array.from({ length: 8 }, () => claimNextReview(db())));
    const ids = claimed.filter((r) => r !== null).map((r) => r!.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(claimed.every((r) => r === null || (r.status === "running" && r.attempts === 1))).toBe(true);
  });

  it("skips a job another worker has locked instead of waiting for it", async () => {
    await seedRepo(db());
    await queueReview(db(), { pr_number: 1, head_sha: "a" });
    await queueReview(db(), { pr_number: 2, head_sha: "b" });
    const workerA = await db().connect();
    try {
      await workerA.query("BEGIN");
      const claimSql = "UPDATE reviews SET status = 'running' WHERE id = (SELECT id FROM reviews WHERE status = 'queued' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id";
      const a = (await workerA.query(claimSql)).rows[0].id;
      const b = await Promise.race([
        claimNextReview(db()).then((r) => r?.id),
        new Promise((resolve) => setTimeout(() => resolve("blocked"), 2000))
      ]);
      expect(a).toBe(1);
      expect(b).toBe(2);
    } finally {
      await workerA.query("ROLLBACK");
      workerA.release();
    }
  });

  it("does not claim a job whose retry time hasn't come", async () => {
    await seedRepo(db());
    await queueReview(db());
    const job = (await claimNextReview(db()))!;
    expect(await retryOrFailReview(db(), job, "timeout")).toBe("queued");
    expect(await claimNextReview(db())).toBeNull();
    const row = (await getReview(db(), job.id))!;
    expect(row.run_at.getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect(row.error).toBe("timeout");
  });

  it("fails a job after the last attempt", async () => {
    await seedRepo(db());
    const id = (await queueReview(db()))!;
    await db().query("UPDATE reviews SET attempts = $2 - 1 WHERE id = $1", [id, MAX_ATTEMPTS]);
    const job = (await claimNextReview(db()))!;
    expect(job.attempts).toBe(MAX_ATTEMPTS);
    expect(await retryOrFailReview(db(), job, "still broken")).toBe("failed");
    expect((await getReview(db(), id))!.status).toBe("failed");
  });

  it("puts jobs stuck in 'running' back in the queue", async () => {
    await seedRepo(db());
    const id = (await queueReview(db()))!;
    await claimNextReview(db());
    expect(await recoverStaleReviews(db(), 10)).toBe(0);
    await db().query("UPDATE reviews SET locked_at = now() - interval '11 minutes' WHERE id = $1", [id]);
    expect(await recoverStaleReviews(db(), 10)).toBe(1);
    expect((await claimNextReview(db()))!.id).toBe(id);
  });

  it("stores findings when completing and deletes everything when the app is uninstalled", async () => {
    const { installationId } = await seedRepo(db());
    const id = (await queueReview(db()))!;
    await completeReview(db(), id, {
      summary: "ok",
      files_reviewed: 1,
      github_review_id: 5,
      findings: [{ path: "a.js", line: 1, severity: "low", category: "style", message: "m" }]
    });
    expect((await getReview(db(), id))!.status).toBe("completed");
    await deleteInstallation(db(), installationId);
    const counts = await db().query("SELECT (SELECT COUNT(*) FROM repositories)::int r, (SELECT COUNT(*) FROM reviews)::int v, (SELECT COUNT(*) FROM findings)::int f");
    expect(counts.rows[0]).toEqual({ r: 0, v: 0, f: 0 });
  });

  it("rejects invalid values at the database level", async () => {
    await seedRepo(db());
    await expect(db().query("UPDATE repositories SET min_severity = 'critical'")).rejects.toThrow(/check constraint/);
  });
});
