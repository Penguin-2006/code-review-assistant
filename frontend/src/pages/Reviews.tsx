import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { REVIEW_STATUSES, type ReviewStatus } from "../api/types";
import { StatusBadge } from "../components/Badges";
import { ErrorBox, Loading } from "../components/States";
import { isActive, shortSha, timeAgo } from "../hooks/format";

export function Reviews() {
  const [params, setParams] = useSearchParams();
  const repository = params.get("repository") ? Number(params.get("repository")) : undefined;
  const status = (params.get("status") ?? "") as ReviewStatus | "";

  const repos = useQuery({ queryKey: ["repos"], queryFn: api.repositories });
  const reviews = useInfiniteQuery({
    queryKey: ["reviews", { repository, status }],
    queryFn: ({ pageParam }) => api.reviews({ repository, status, before: pageParam }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (query) => (query.state.data?.pages.some((p) => p.reviews.some((r) => isActive(r.status))) ? 4000 : false)
  });

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const rows = reviews.data?.pages.flatMap((page) => page.reviews) ?? [];

  return (
    <div className="page">
      <h1>Reviews</h1>
      <div className="filters">
        <label>
          Repository
          <select value={repository ?? ""} onChange={(e) => setFilter("repository", e.target.value)}>
            <option value="">All repositories</option>
            {repos.data?.repositories.map((repo) => (
              <option key={repo.id} value={repo.id}>
                {repo.full_name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setFilter("status", e.target.value)}>
            <option value="">Any status</option>
            {REVIEW_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      {reviews.isPending ? (
        <Loading />
      ) : reviews.isError ? (
        <ErrorBox error={reviews.error} onRetry={() => reviews.refetch()} />
      ) : rows.length === 0 ? (
        <p className="muted">No reviews match these filters.</p>
      ) : (
        <>
          <table className="table">
            <thead>
              <tr>
                <th>Pull request</th>
                <th>Commit</th>
                <th>Status</th>
                <th>Comments</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((review) => (
                <tr key={review.id}>
                  <td>
                    <Link to={`/reviews/${review.id}`}>
                      {review.full_name}#{review.pr_number}
                    </Link>{" "}
                    {review.pr_title}
                  </td>
                  <td className="mono">{shortSha(review.head_sha)}</td>
                  <td>
                    <StatusBadge status={review.status} />
                  </td>
                  <td>{review.status === "completed" ? review.finding_count : "–"}</td>
                  <td className="muted">{timeAgo(review.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {reviews.hasNextPage && (
            <button type="button" className="button secondary" onClick={() => reviews.fetchNextPage()} disabled={reviews.isFetchingNextPage}>
              {reviews.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
