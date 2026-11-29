import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { ErrorBox, Loading } from "../components/States";
import { timeAgo } from "../hooks/format";

export function Demo() {
  const demo = useQuery({ queryKey: ["demo"], queryFn: api.demoReviews });

  if (demo.isPending) return <Loading />;
  if (demo.isError) return <ErrorBox error={demo.error} onRetry={() => demo.refetch()} />;
  const { repository, reviews } = demo.data;

  return (
    <div className="page">
      <h1>Example reviews</h1>
      {repository ? (
        <p className="lead">
          Real reviews the bot posted on pull requests in the public repository{" "}
          <a href={`https://github.com/${repository}/pulls?q=is%3Apr`} target="_blank" rel="noreferrer">
            {repository}
          </a>
          .
        </p>
      ) : (
        <p className="muted">No example repository is set up yet.</p>
      )}
      <ul className="review-list">
        {reviews.map((review) => (
          <li key={review.id}>
            <Link to={`/demo/${review.id}`}>
              #{review.pr_number} {review.pr_title}
            </Link>
            <span className="muted">
              {review.finding_count} comment{review.finding_count === 1 ? "" : "s"} · {timeAgo(review.created_at)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
