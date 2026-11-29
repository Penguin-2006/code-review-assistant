export type Severity = "low" | "medium" | "high";
export type Category = "bug" | "security" | "performance" | "style" | "complexity";
export type ReviewStatus = "queued" | "running" | "completed" | "failed" | "skipped";

export const REVIEW_STATUSES: ReviewStatus[] = ["queued", "running", "completed", "failed", "skipped"];
export const SEVERITIES: Severity[] = ["low", "medium", "high"];

export interface User {
  id: number;
  login: string;
  avatar_url: string | null;
}

export interface Repository {
  id: number;
  installation_id: number;
  full_name: string;
  private: boolean;
  enabled: boolean;
  min_severity: Severity;
  ignore_paths: string[];
  account_login: string;
  review_count: number;
  last_review_at: string | null;
}

export interface Review {
  id: number;
  repository_id: number;
  full_name: string;
  pr_number: number;
  pr_title: string;
  pr_url: string;
  pr_author: string | null;
  head_sha: string;
  status: ReviewStatus;
  attempts: number;
  summary: string | null;
  error: string | null;
  files_reviewed: number | null;
  github_review_id: number | null;
  created_at: string;
  completed_at: string | null;
  finding_count?: number;
}

export interface Finding {
  id: number;
  path: string;
  line: number;
  severity: Severity;
  category: Category;
  message: string;
  suggestion: string | null;
}

export interface SnippetFinding {
  line?: number | null;
  severity: Severity;
  category: Category;
  message: string;
  suggestion?: string | null;
}

export interface Snippet {
  id: number;
  language: string;
  code: string;
  summary: string;
  findings: SnippetFinding[];
  created_at: string;
}

export interface Meta {
  appUrl: string;
  installUrl: string;
  demoRepository: string | null;
}

export interface ReviewPage {
  reviews: Review[];
  nextCursor: number | null;
}
