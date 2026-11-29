import { useSlowNotice } from "../hooks/useSlowNotice";

export function Loading({ label = "Loading…" }: { label?: string }) {
  const slow = useSlowNotice(true);
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
      {slow && <p className="muted">The server sleeps when idle on the free plan; waking it can take up to a minute.</p>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="error-box" role="alert">
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="button secondary small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
