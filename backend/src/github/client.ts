import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";

export interface PullRequestInfo {
  number: number;
  title: string;
  html_url: string;
  state: string;
  draft: boolean;
  head_sha: string;
  author: string | null;
}

export interface PullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

export interface ReviewComment {
  path: string;
  line: number;
  body: string;
}

export interface CreateReviewInput {
  installationId: number;
  owner: string;
  repo: string;
  pullNumber: number;
  commitSha: string;
  body: string;
  comments: ReviewComment[];
}

export interface GitHubClient {
  getPullRequest(installationId: number, owner: string, repo: string, pullNumber: number): Promise<PullRequestInfo>;
  listPullRequestFiles(installationId: number, owner: string, repo: string, pullNumber: number): Promise<PullRequestFile[]>;
  listOpenPullRequests(installationId: number, owner: string, repo: string): Promise<PullRequestInfo[]>;
  createReview(input: CreateReviewInput): Promise<{ id: number }>;
}

export class GitHubApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const toPullRequestInfo = (pr: {
  number: number;
  title: string;
  html_url: string;
  state: string;
  draft?: boolean;
  head: { sha: string };
  user: { login: string } | null;
}): PullRequestInfo => ({
  number: pr.number,
  title: pr.title,
  html_url: pr.html_url,
  state: pr.state,
  draft: pr.draft ?? false,
  head_sha: pr.head.sha,
  author: pr.user?.login ?? null
});

const wrap = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call();
  } catch (error) {
    const status = (error as { status?: number }).status ?? 0;
    throw new GitHubApiError((error as Error).message, status);
  }
};

export const createGitHubClient = (options: { appId: string; privateKey: string }): GitHubClient => {
  const clients = new Map<number, Octokit>();

  const forInstallation = (installationId: number): Octokit => {
    let client = clients.get(installationId);
    if (!client) {
      client = new Octokit({
        authStrategy: createAppAuth,
        auth: { appId: options.appId, privateKey: options.privateKey, installationId },
        userAgent: "code-review-assistant"
      });
      clients.set(installationId, client);
    }
    return client;
  };

  return {
    getPullRequest: (installationId, owner, repo, pullNumber) =>
      wrap(async () => {
        const { data } = await forInstallation(installationId).pulls.get({ owner, repo, pull_number: pullNumber });
        return toPullRequestInfo(data);
      }),

    listPullRequestFiles: (installationId, owner, repo, pullNumber) =>
      wrap(async () => {
        const files = await forInstallation(installationId).paginate(forInstallation(installationId).pulls.listFiles, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100
        });
        return files.map((file) => ({
          filename: file.filename,
          status: file.status,
          additions: file.additions,
          deletions: file.deletions,
          patch: file.patch
        }));
      }),

    listOpenPullRequests: (installationId, owner, repo) =>
      wrap(async () => {
        const { data } = await forInstallation(installationId).pulls.list({
          owner,
          repo,
          state: "open",
          per_page: 50,
          sort: "updated",
          direction: "desc"
        });
        return data.map(toPullRequestInfo);
      }),

    createReview: (input) =>
      wrap(async () => {
        const { data } = await forInstallation(input.installationId).pulls.createReview({
          owner: input.owner,
          repo: input.repo,
          pull_number: input.pullNumber,
          commit_id: input.commitSha,
          event: "COMMENT",
          body: input.body,
          comments: input.comments.map((comment) => ({ ...comment, side: "RIGHT" as const }))
        });
        return { id: data.id };
      })
  };
};
