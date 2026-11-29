import { z } from "zod";
import type { Db } from "../db/pool.js";
import {
  deleteInstallation,
  deleteRepositories,
  getRepository,
  setInstallationSuspended,
  upsertInstallation,
  upsertRepository
} from "../db/repositories.js";
import { enqueueReview } from "../db/reviews.js";
import type { Logger } from "../logger.js";

const account = z.object({ login: z.string(), type: z.string() });
const repoRef = z.object({ id: z.number(), full_name: z.string(), private: z.boolean() });

const installationEvent = z.object({
  action: z.string(),
  installation: z.object({ id: z.number(), account }),
  repositories: z.array(repoRef).optional()
});

const installationRepositoriesEvent = z.object({
  action: z.enum(["added", "removed"]),
  installation: z.object({ id: z.number(), account }),
  repositories_added: z.array(repoRef).default([]),
  repositories_removed: z.array(z.object({ id: z.number() })).default([])
});

const pullRequestEvent = z.object({
  action: z.string(),
  installation: z.object({ id: z.number() }),
  repository: repoRef.extend({ owner: account }),
  pull_request: z.object({
    number: z.number(),
    title: z.string(),
    html_url: z.string(),
    draft: z.boolean().optional(),
    state: z.string(),
    head: z.object({ sha: z.string() }),
    user: z.object({ login: z.string() }).nullable()
  })
});

const REVIEW_ACTIONS = new Set(["opened", "synchronize", "reopened", "ready_for_review"]);

export type WebhookOutcome = { handled: boolean; reviewId?: number; note?: string };

export const handleWebhook = async (
  deps: { db: Db; logger: Logger; onQueued: () => void; onInstalled: () => void },
  event: string,
  payload: unknown
): Promise<WebhookOutcome> => {
  const { db } = deps;

  switch (event) {
    case "ping":
      return { handled: true, note: "pong" };

    case "installation": {
      const data = installationEvent.parse(payload);
      const id = data.installation.id;
      if (data.action === "deleted") {
        await deleteInstallation(db, id);
      } else if (data.action === "suspend" || data.action === "unsuspend") {
        await setInstallationSuspended(db, id, data.action === "suspend");
      } else if (data.action === "created" || data.action === "new_permissions_accepted") {
        await upsertInstallation(db, { id, account_login: data.installation.account.login, account_type: data.installation.account.type });
        for (const repo of data.repositories ?? []) {
          await upsertRepository(db, { ...repo, installation_id: id });
        }
        deps.onInstalled();
      }
      return { handled: true, note: `installation ${data.action}` };
    }

    case "installation_repositories": {
      const data = installationRepositoriesEvent.parse(payload);
      const id = data.installation.id;
      await upsertInstallation(db, { id, account_login: data.installation.account.login, account_type: data.installation.account.type });
      for (const repo of data.repositories_added) {
        await upsertRepository(db, { ...repo, installation_id: id });
      }
      if (data.repositories_removed.length) {
        await deleteRepositories(db, data.repositories_removed.map((repo) => repo.id));
      }
      if (data.repositories_added.length) deps.onInstalled();
      return { handled: true, note: `repositories ${data.action}` };
    }

    case "pull_request": {
      const data = pullRequestEvent.parse(payload);
      const pr = data.pull_request;
      if (!REVIEW_ACTIONS.has(data.action)) return { handled: false, note: `ignored action ${data.action}` };
      if (pr.draft) return { handled: false, note: "draft pull request" };
      if (pr.state !== "open") return { handled: false, note: "pull request not open" };

      if (!(await getRepository(db, data.repository.id))) {
        await upsertInstallation(db, {
          id: data.installation.id,
          account_login: data.repository.owner.login,
          account_type: data.repository.owner.type
        });
        await upsertRepository(db, { ...data.repository, installation_id: data.installation.id });
      }

      const reviewId = await enqueueReview(db, {
        repository_id: data.repository.id,
        pr_number: pr.number,
        pr_title: pr.title,
        pr_url: pr.html_url,
        pr_author: pr.user?.login ?? null,
        head_sha: pr.head.sha
      });
      if (reviewId === null) return { handled: false, note: "commit already reviewed" };
      deps.onQueued();
      return { handled: true, reviewId };
    }

    default:
      return { handled: false, note: `ignored event ${event}` };
  }
};
