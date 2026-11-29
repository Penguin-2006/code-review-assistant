import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import { StatusBadge } from "../components/Badges";
import { FindingList } from "../components/FindingList";
import { ErrorBox, Loading } from "../components/States";
import { isActive, shortSha, timeAgo } from "../hooks/format";

export function ReviewDetail({ demo = false }: { demo?: boolean }) {
  const id = Number(useParams().id);
  const queryClient = useQueryClient();
  const queryKey = [demo ? "demo-review" : "review", id];

  const detail = useQuery({
    queryKey,
    queryFn: () => (demo ? api.demoReview(id) : api.review(id)),
    refetchInterval: (query) => (query.state.data && isActive(query.state.data.review.status) ? 3000 : false)
  });

  const retry = useMutation({
    mutationFn: () => api.retryReview(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ["reviews"] });
    }
  });

  if (detail.isPending) return <Loading />;
  if (detail.isError) return <ErrorBox error={detail.error} onRetry={() => detail.refetch()} />;

  const { review, findings } = detail.data;
  const fileUrl = (path: string, line: number) => `https://github.com/${review.full_name}/blob/${review.head_sha}/${path}#L${line}`;

  return (
    <div className="page">
      <Link to={demo ? "/demo" : "/reviews"}>← {demo ? "Examples" : "Reviews"}</Link>
      <h1>
        {review.pr_title} <span className="muted">#{review.pr_number}</span>
      </h1>
      <p className="meta-line">
        <StatusBadge status={review.status} />
        <span>{review.full_name}</span>
        <span className="mono">{shortSha(review.head_sha)}</span>
        {review.pr_author && <span>by {review.pr_author}</span>}
        <span className="muted">{timeAgo(review.created_at)}</span>
        <a href={review.pr_url} target="_blank" rel="noreferrer">
          Open on GitHub ↗
        </a>
      </p>

      {isActive(review.status) && <Loading label={review.status === "queued" ? "Waiting for the worker…" : "Reviewing the diff…"} />}

      {review.error && review.status !== "completed" && (
        <div className={review.status === "failed" ? "error-box" : "note"}>
          <p>
            {review.status === "queued" ? "Last attempt failed, retrying soon: " : ""}
            {review.error}
          </p>
          {review.status === "failed" && !demo && (
            <button type="button" className="button small" onClick={() => retry.mutate()} disabled={retry.isPending}>
              {retry.isPending ? "Retrying…" : "Retry review"}
            </button>
          )}
        </div>
      )}
      {retry.isError && <ErrorBox error={retry.error} />}

      {review.status === "completed" && (
        <>
          <section>
            <h2>Summary</h2>
            <p>{review.summary}</p>
            <p className="muted">
              {findings.length} comment{findings.length === 1 ? "" : "s"} on {review.files_reviewed} file{review.files_reviewed === 1 ? "" : "s"}
            </p>
          </section>
          <section>
            <h2>Comments</h2>
            <FindingList findings={findings} fileUrl={fileUrl} />
          </section>
        </>
      )}
    </div>
  );
}
