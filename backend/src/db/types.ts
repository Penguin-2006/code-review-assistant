export const SEVERITIES = ["low", "medium", "high"] as const;
export const CATEGORIES = ["bug", "security", "performance", "style", "complexity"] as const;
export const REVIEW_STATUSES = ["queued", "running", "completed", "failed", "skipped"] as const;

export type Severity = (typeof SEVERITIES)[number];
export type Category = (typeof CATEGORIES)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface Installation {
  id: number;
  account_login: string;
  account_type: string;
  suspended: boolean;
  created_at: Date;
}

export interface Repository {
  id: number;
  installation_id: number;
  full_name: string;
  private: boolean;
  enabled: boolean;
  min_severity: Severity;
  ignore_paths: string[];
  created_at: Date;
}

export interface User {
  id: number;
  login: string;
  avatar_url: string | null;
}

export interface Review {
  id: number;
  repository_id: number;
  pr_number: number;
  pr_title: string;
  pr_url: string;
  pr_author: string | null;
  head_sha: string;
  status: ReviewStatus;
  attempts: number;
  run_at: Date;
  locked_at: Date | null;
  summary: string | null;
  error: string | null;
  files_reviewed: number | null;
  github_review_id: number | null;
  created_at: Date;
  completed_at: Date | null;
}

export interface FindingInput {
  path: string;
  line: number;
  severity: Severity;
  category: Category;
  message: string;
  suggestion?: string | null;
}

export interface Finding extends FindingInput {
  id: number;
  review_id: number;
  suggestion: string | null;
}
