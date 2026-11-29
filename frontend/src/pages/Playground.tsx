import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../api/client";
import type { Snippet } from "../api/types";
import { CategoryTag, SeverityBadge } from "../components/Badges";
import { ErrorBox, Loading } from "../components/States";
import { timeAgo } from "../hooks/format";

const LANGUAGES = [
  ["javascript", "JavaScript"],
  ["typescript", "TypeScript"],
  ["python", "Python"],
  ["java", "Java"],
  ["c", "C"],
  ["cpp", "C++"],
  ["csharp", "C#"],
  ["go", "Go"],
  ["rust", "Rust"],
  ["php", "PHP"],
  ["ruby", "Ruby"],
  ["kotlin", "Kotlin"],
  ["swift", "Swift"],
  ["sql", "SQL"]
] as const;

const MAX_CHARS = 20000;

export function Playground() {
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState("javascript");
  const [code, setCode] = useState("");
  const [shown, setShown] = useState<Snippet | null>(null);

  const history = useQuery({ queryKey: ["snippets"], queryFn: api.snippetHistory });
  const review = useMutation({
    mutationFn: () => api.reviewSnippet({ language, code }),
    onSuccess: ({ snippet }) => {
      setShown(snippet);
      void queryClient.invalidateQueries({ queryKey: ["snippets"] });
    }
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    review.mutate();
  };

  return (
    <div className="page playground">
      <h1>Playground</h1>
      <p className="muted">Paste a snippet to review it without opening a pull request. Limit: 10 reviews per 10 minutes.</p>
      <form className="form" onSubmit={onSubmit}>
        <label>
          Language
          <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Code
          <textarea
            className="code-input"
            rows={14}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={MAX_CHARS}
            spellCheck={false}
            placeholder="Paste code here"
            aria-describedby="code-count"
          />
        </label>
        <span id="code-count" className="hint">
          {code.length.toLocaleString()} / {MAX_CHARS.toLocaleString()} characters
        </span>
        {review.isError && <ErrorBox error={review.error} />}
        <button type="submit" className="button" disabled={review.isPending || code.trim() === ""}>
          {review.isPending ? "Reviewing…" : "Review code"}
        </button>
      </form>

      {review.isPending && <Loading label="The AI is reading your code…" />}
      {shown && !review.isPending && <SnippetResult snippet={shown} />}

      <section>
        <h2>Your recent snippets</h2>
        {history.isError && <ErrorBox error={history.error} />}
        {history.data?.snippets.length === 0 && <p className="muted">Nothing yet.</p>}
        <ul className="review-list">
          {history.data?.snippets.map((snippet) => (
            <li key={snippet.id}>
              <button type="button" className="link-button" onClick={() => setShown(snippet)}>
                {snippet.language}: {snippet.code.split("\n")[0]!.slice(0, 60) || "(blank first line)"}
              </button>
              <span className="muted">
                {snippet.findings.length} finding{snippet.findings.length === 1 ? "" : "s"} · {timeAgo(snippet.created_at)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function SnippetResult({ snippet }: { snippet: Snippet }) {
  const lines = snippet.code.split("\n");
  return (
    <section className="result" aria-label="Review result">
      <h2>Result</h2>
      <p>{snippet.summary}</p>
      {snippet.findings.length === 0 ? (
        <p className="muted">No problems found.</p>
      ) : (
        <ul className="findings">
          {snippet.findings.map((finding, index) => (
            <li key={index} className={`finding severity-border-${finding.severity}`}>
              <div className="finding-head">
                <SeverityBadge severity={finding.severity} />
                <CategoryTag category={finding.category} />
                {finding.line ? <span className="line-link">line {finding.line}</span> : null}
              </div>
              {finding.line && lines[finding.line - 1] !== undefined && <pre className="code-line">{lines[finding.line - 1]}</pre>}
              <p>{finding.message}</p>
              {finding.suggestion && (
                <p className="suggestion">
                  <strong>Suggestion:</strong> {finding.suggestion}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
