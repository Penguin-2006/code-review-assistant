import type { Finding } from "../api/types";
import { groupByPath } from "../hooks/format";
import { CategoryTag, SeverityBadge } from "./Badges";

export function FindingList({ findings, fileUrl }: { findings: Finding[]; fileUrl?: (path: string, line: number) => string }) {
  if (findings.length === 0) return <p className="muted">No problems were reported for this commit.</p>;
  return (
    <div className="finding-groups">
      {groupByPath(findings).map(([path, items]) => (
        <section key={path} className="finding-group">
          <h3 className="file-path">{path}</h3>
          <ul className="findings">
            {items.map((finding) => (
              <li key={finding.id} className={`finding severity-border-${finding.severity}`}>
                <div className="finding-head">
                  <SeverityBadge severity={finding.severity} />
                  <CategoryTag category={finding.category} />
                  {fileUrl ? (
                    <a className="line-link" href={fileUrl(path, finding.line)} target="_blank" rel="noreferrer">
                      line {finding.line}
                    </a>
                  ) : (
                    <span className="line-link">line {finding.line}</span>
                  )}
                </div>
                <p>{finding.message}</p>
                {finding.suggestion && (
                  <p className="suggestion">
                    <strong>Suggestion:</strong> {finding.suggestion}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
