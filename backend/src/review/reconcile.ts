import type { Db } from "../db/pool.js";
import { listActiveRepositories } from "../db/repositories.js";
import { enqueueReview } from "../db/reviews.js";
import type { GitHubClient } from "../github/client.js";
import type { Logger } from "../logger.js";

export const reconcile = async (deps: { db: Db; github: GitHubClient; logger: Logger }): Promise<number> => {
  let queued = 0;
  for (const repo of await listActiveRepositories(deps.db)) {
    const [owner, name] = repo.full_name.split("/") as [string, string];
    try {
      const pulls = await deps.github.listOpenPullRequests(repo.installation_id, owner, name);
      for (const pr of pulls) {
        if (pr.draft) continue;
        const id = await enqueueReview(deps.db, {
          repository_id: repo.id,
          pr_number: pr.number,
          pr_title: pr.title,
          pr_url: pr.html_url,
          pr_author: pr.author,
          head_sha: pr.head_sha
        });
        if (id !== null) queued += 1;
      }
    } catch (error) {
      deps.logger.warn(`Could not check open pull requests in ${repo.full_name}`, error);
    }
  }
  if (queued) deps.logger.info(`Reconcile queued ${queued} missed review(s)`);
  return queued;
};
