import type { Db } from "../db/pool.js";
import { getInstallation, getRepository } from "../db/repositories.js";
import {
  claimNextReview,
  completeReview,
  recoverStaleReviews,
  retryOrFailReview,
  skipReview
} from "../db/reviews.js";
import type { FindingInput, Review } from "../db/types.js";
import { GitHubApiError, type GitHubClient, type ReviewComment } from "../github/client.js";
import type { Logger } from "../logger.js";
import type { ReviewAi } from "./ai.js";
import { filterFindings, selectFiles } from "./filters.js";

export interface WorkerDeps {
  db: Db;
  github: GitHubClient;
  ai: ReviewAi;
  logger: Logger;
}

const SEVERITY_LABEL = { high: "High", medium: "Medium", low: "Low" } as const;

export const formatComment = (finding: FindingInput): string => {
  const lines = [`**${SEVERITY_LABEL[finding.severity]} · ${finding.category}**`, "", finding.message];
  if (finding.suggestion) lines.push("", `**Suggestion:** ${finding.suggestion}`);
  return lines.join("\n");
};

export const formatReviewBody = (options: {
  summary: string;
  commentCount: number;
  filesReviewed: number;
  skipped: { path: string; reason: string }[];
  inlineFailed?: FindingInput[];
}): string => {
  const parts = ["## AI code review", "", options.summary, ""];
  parts.push(
    `${options.commentCount} comment${options.commentCount === 1 ? "" : "s"} · ${options.filesReviewed} file${options.filesReviewed === 1 ? "" : "s"} reviewed`
  );
  if (options.inlineFailed?.length) {
    parts.push("", "### Findings");
    for (const finding of options.inlineFailed) {
      parts.push(`- \`${finding.path}:${finding.line}\` ${formatComment(finding).replace(/\n+/g, " ")}`);
    }
  }
  if (options.skipped.length) {
    parts.push("", `<details><summary>${options.skipped.length} file(s) not reviewed</summary>`, "");
    for (const file of options.skipped) parts.push(`- \`${file.path}\`: ${file.reason}`);
    parts.push("", "</details>");
  }
  parts.push("", "<sub>Automated review by Code Review Assistant. It can be wrong, so use your judgement.</sub>");
  return parts.join("\n");
};

export const processReview = async (deps: WorkerDeps, review: Review): Promise<void> => {
  const { db, github, ai } = deps;

  const repo = await getRepository(db, review.repository_id);
  if (!repo) return;
  const installation = await getInstallation(db, repo.installation_id);
  if (!installation || installation.suspended) {
    await skipReview(db, review.id, "The app is suspended for this account");
    return;
  }
  if (!repo.enabled) {
    await skipReview(db, review.id, "Reviews are turned off for this repository");
    return;
  }

  const [owner, name] = repo.full_name.split("/") as [string, string];
  const pr = await github.getPullRequest(installation.id, owner, name, review.pr_number);
  if (pr.state !== "open") {
    await skipReview(db, review.id, "The pull request was closed");
    return;
  }
  if (pr.head_sha !== review.head_sha) {
    await skipReview(db, review.id, "Superseded by a newer commit");
    return;
  }

  const changed = await github.listPullRequestFiles(installation.id, owner, name, review.pr_number);
  const { files, skipped } = selectFiles(changed, repo.ignore_paths);
  if (files.length === 0) {
    await skipReview(db, review.id, "No reviewable changes (only ignored, deleted, binary or very large files)");
    return;
  }

  const result = await ai.reviewDiff({ title: pr.title, files });
  const findings = filterFindings(result.findings, files, repo.min_severity);
  const comments: ReviewComment[] = findings.map((finding) => ({
    path: finding.path,
    line: finding.line,
    body: formatComment(finding)
  }));

  const base = {
    installationId: installation.id,
    owner,
    repo: name,
    pullNumber: review.pr_number,
    commitSha: review.head_sha
  };
  let posted: { id: number };
  try {
    posted = await github.createReview({
      ...base,
      body: formatReviewBody({ summary: result.summary, commentCount: comments.length, filesReviewed: files.length, skipped }),
      comments
    });
  } catch (error) {
    if (!(error instanceof GitHubApiError && error.status === 422 && comments.length > 0)) throw error;
    deps.logger.warn(`Inline comments rejected for review ${review.id}; posting a summary instead`);
    posted = await github.createReview({
      ...base,
      body: formatReviewBody({
        summary: result.summary,
        commentCount: comments.length,
        filesReviewed: files.length,
        skipped,
        inlineFailed: findings
      }),
      comments: []
    });
  }

  await completeReview(db, review.id, {
    summary: result.summary,
    files_reviewed: files.length,
    github_review_id: posted.id,
    findings
  });
};

const isPermanent = (error: unknown) =>
  error instanceof GitHubApiError && (error.status === 404 || error.status === 410 || error.status === 403);

export const drainQueue = async (deps: WorkerDeps): Promise<number> => {
  let processed = 0;
  for (;;) {
    const review = await claimNextReview(deps.db);
    if (!review) return processed;
    processed += 1;
    try {
      await processReview(deps, review);
      deps.logger.info(`Review ${review.id} finished (PR #${review.pr_number})`);
    } catch (error) {
      const message = (error as Error).message.slice(0, 500);
      if (isPermanent(error)) {
        await skipReview(deps.db, review.id, `GitHub refused access: ${message}`);
      } else {
        const status = await retryOrFailReview(deps.db, review, message);
        deps.logger.warn(`Review ${review.id} ${status === "queued" ? "will be retried" : "failed"}`, message);
      }
    }
  }
};

export const startWorker = (deps: WorkerDeps, options: { intervalMs?: number; staleMinutes?: number } = {}) => {
  const intervalMs = options.intervalMs ?? 5000;
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;

  const tick = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await recoverStaleReviews(deps.db, options.staleMinutes ?? 10);
          await drainQueue(deps);
        } while (again && !stopped);
      } catch (error) {
        deps.logger.error("Worker error", error);
      } finally {
        running = null;
      }
    })();
    return running;
  };

  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  void tick();

  return {
    notify: () => void tick(),
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await running;
    }
  };
};

export type Worker = ReturnType<typeof startWorker>;
