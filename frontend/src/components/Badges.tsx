import type { Category, ReviewStatus, Severity } from "../api/types";

const STATUS_TEXT: Record<ReviewStatus, string> = {
  queued: "Queued",
  running: "Reviewing…",
  completed: "Completed",
  failed: "Failed",
  skipped: "Skipped"
};

export function StatusBadge({ status }: { status: ReviewStatus }) {
  return <span className={`badge status-${status}`}>{STATUS_TEXT[status]}</span>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={`badge severity-${severity}`}>{severity}</span>;
}

export function CategoryTag({ category }: { category: Category }) {
  return <span className={`tag category-${category}`}>{category}</span>;
}
