import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { REVIEW_STATUSES } from "../api/types";
import { StatusBadge } from "../components/Badges";
import { ErrorBox, Loading } from "../components/States";
import { isActive, timeAgo } from "../hooks/format";

export function Dashboard() {
  const repos = useQuery({ queryKey: ["repos"], queryFn: api.repositories });
  const stats = useQuery({ queryKey: ["stats"], queryFn: api.reviewStats });
  const recent = useQuery({
    queryKey: ["reviews", "recent"],
    queryFn: () => api.reviews({}),
    refetchInterval: (query) => (query.state.data?.reviews.some((r) => isActive(r.status)) ? 4000 : false)
  });
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity });

  if (repos.isPending) return <Loading />;
  if (repos.isError) return <ErrorBox error={repos.error} onRetry={() => repos.refetch()} />;

  const repositories = repos.data.repositories;

  return (
    <div className="page">
      <h1>Dashboard</h1>

      {stats.data && (
        <div className="stats">
          {REVIEW_STATUSES.map((status) => (
            <Link key={status} className="stat" to={`/reviews?status=${status}`}>
              <span className="stat-number">{stats.data.counts[status]}</span>
              <span className="stat-label">{status}</span>
            </Link>
          ))}
        </div>
      )}

      <section>
        <div className="section-head">
          <h2>Repositories</h2>
          {meta.data && (
            <a href={meta.data.installUrl} className="button secondary small">
              Add repositories
            </a>
          )}
        </div>
        {repositories.length === 0 ? (
          <div className="empty">
            <p>No repositories yet.</p>
            <ol>
              <li>{meta.data ? <a href={meta.data.installUrl}>Install the GitHub App</a> : "Install the GitHub App"} and pick the repositories to review.</li>
              <li>
                Then <a href={api.signInUrl()}>sign in again</a> so the dashboard can see them.
              </li>
            </ol>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Repository</th>
                <th>Reviews</th>
                <th>Minimum severity</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {repositories.map((repo) => (
                <tr key={repo.id}>
                  <td>
                    <Link to={`/reviews?repository=${repo.id}`}>{repo.full_name}</Link>
                    {repo.private && <span className="tag">private</span>}
                  </td>
                  <td>
                    {repo.review_count}
                    {repo.last_review_at && <span className="muted"> · last {timeAgo(repo.last_review_at)}</span>}
                  </td>
                  <td>{repo.min_severity}</td>
                  <td>{repo.enabled ? "On" : "Off"}</td>
                  <td>
                    <Link to={`/repos/${repo.id}`}>Settings</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>Recent reviews</h2>
          <Link to="/reviews">View all</Link>
        </div>
        {recent.data?.reviews.length === 0 && <p className="muted">Open a pull request in one of your repositories to get the first review.</p>}
        <ul className="review-list">
          {recent.data?.reviews.slice(0, 5).map((review) => (
            <li key={review.id}>
              <Link to={`/reviews/${review.id}`}>
                {review.full_name}#{review.pr_number} {review.pr_title}
              </Link>
              <StatusBadge status={review.status} />
              <span className="muted">{timeAgo(review.created_at)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
