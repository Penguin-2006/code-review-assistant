import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../hooks/auth";

export function Home() {
  const { token } = useAuth();
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity });

  return (
    <div className="home">
      <section className="hero">
        <h1>AI code review on every pull request</h1>
        <p className="lead">
          Install the GitHub App on a repository. Whenever a pull request is opened or updated, it reads the changes and
          leaves comments on the exact lines that have bugs, security holes or confusing code.
        </p>
        <div className="actions">
          {meta.data ? (
            <a className="button" href={meta.data.installUrl}>
              Install on GitHub
            </a>
          ) : (
            <span className="button disabled" aria-disabled="true">
              Install on GitHub
            </span>
          )}
          {token ? (
            <Link className="button secondary" to="/dashboard">
              Open dashboard
            </Link>
          ) : (
            <a className="button secondary" href={api.signInUrl()}>
              Sign in with GitHub
            </a>
          )}
          <Link to="/demo">See example reviews →</Link>
        </div>
      </section>

      <section className="how">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <h3>1. Pull request opened</h3>
            <p>GitHub sends a signed webhook. The server checks the signature and queues a review job in PostgreSQL.</p>
          </li>
          <li>
            <h3>2. Diff reviewed</h3>
            <p>A background worker fetches the changed files, skips lockfiles and build output, and asks the AI to review the diff.</p>
          </li>
          <li>
            <h3>3. Comments posted</h3>
            <p>Findings are checked against the real diff lines and posted as one review with inline comments.</p>
          </li>
        </ol>
      </section>

      <section className="how">
        <h2>Also included</h2>
        <ul className="plain-list">
          <li>Per-repository settings: turn reviews off, set a minimum severity, ignore paths.</li>
          <li>Review history with live status, and a retry button for failed reviews.</li>
          <li>A playground to review a pasted snippet without opening a pull request.</li>
        </ul>
      </section>
    </div>
  );
}
