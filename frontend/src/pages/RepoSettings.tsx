import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import { SEVERITIES, type Repository, type Severity } from "../api/types";
import { ErrorBox, Loading } from "../components/States";

export function RepoSettings() {
  const id = Number(useParams().id);
  const repos = useQuery({ queryKey: ["repos"], queryFn: api.repositories });

  if (repos.isPending) return <Loading />;
  if (repos.isError) return <ErrorBox error={repos.error} onRetry={() => repos.refetch()} />;
  const repo = repos.data.repositories.find((r) => r.id === id);
  if (!repo) return <ErrorBox error={new Error("Repository not found.")} />;
  return <SettingsForm key={repo.id} repo={repo} />;
}

function SettingsForm({ repo }: { repo: Repository }) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(repo.enabled);
  const [minSeverity, setMinSeverity] = useState<Severity>(repo.min_severity);
  const [ignoreText, setIgnoreText] = useState(repo.ignore_paths.join("\n"));

  const save = useMutation({
    mutationFn: () =>
      api.updateRepository(repo.id, {
        enabled,
        min_severity: minSeverity,
        ignore_paths: ignoreText.split("\n").map((line) => line.trim()).filter(Boolean)
      }),
    onSuccess: ({ repository }) => {
      setIgnoreText(repository.ignore_paths.join("\n"));
      void queryClient.invalidateQueries({ queryKey: ["repos"] });
    }
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <div className="page narrow">
      <Link to="/dashboard">← Dashboard</Link>
      <h1>{repo.full_name}</h1>
      <form className="form" onSubmit={onSubmit}>
        <label className="checkbox">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Review new pull requests in this repository
        </label>

        <label>
          Minimum severity to comment on
          <select value={minSeverity} onChange={(e) => setMinSeverity(e.target.value as Severity)}>
            {SEVERITIES.map((severity) => (
              <option key={severity} value={severity}>
                {severity}
              </option>
            ))}
          </select>
        </label>

        <label>
          Paths to ignore (one pattern per line)
          <textarea
            rows={5}
            value={ignoreText}
            onChange={(e) => setIgnoreText(e.target.value)}
            placeholder={"docs/**\n**/*.test.ts"}
            spellCheck={false}
            aria-describedby="ignore-hint"
          />
        </label>
        <span id="ignore-hint" className="hint">
          Lockfiles, build output, minified files and images are always skipped.
        </span>

        {save.isError && <ErrorBox error={save.error} />}
        {save.isSuccess && !save.isPending && <p className="success" role="status">Settings saved.</p>}
        <button type="submit" className="button" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save settings"}
        </button>
      </form>
    </div>
  );
}
