import picomatch from "picomatch";
import type { FindingInput, Severity } from "../db/types.js";
import type { PullRequestFile } from "../github/client.js";
import { parsePatch, type ParsedFile } from "./diff.js";

export const DEFAULT_IGNORES = [
  "**/package-lock.json",
  "**/yarn.lock",
  "**/pnpm-lock.yaml",
  "**/*.lock",
  "**/*.min.js",
  "**/*.min.css",
  "**/*.map",
  "**/dist/**",
  "**/build/**",
  "**/node_modules/**",
  "**/vendor/**",
  "**/*.{png,jpg,jpeg,gif,svg,ico,webp,pdf,zip}"
];

export const LIMITS = {
  maxFiles: 20,
  maxPatchChars: 12000,
  maxTotalChars: 60000,
  maxComments: 15
};

const SEVERITY_RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2 };

export interface SelectedFiles {
  files: ParsedFile[];
  skipped: { path: string; reason: string }[];
}

export const selectFiles = (changed: PullRequestFile[], ignorePaths: string[]): SelectedFiles => {
  const isIgnored = picomatch([...DEFAULT_IGNORES, ...ignorePaths], { dot: true });
  const files: ParsedFile[] = [];
  const skipped: SelectedFiles["skipped"] = [];
  let total = 0;

  for (const file of changed) {
    if (file.status === "removed") skipped.push({ path: file.filename, reason: "deleted" });
    else if (!file.patch) skipped.push({ path: file.filename, reason: "binary or too large for GitHub to show" });
    else if (isIgnored(file.filename)) skipped.push({ path: file.filename, reason: "ignored path" });
    else if (file.patch.length > LIMITS.maxPatchChars) skipped.push({ path: file.filename, reason: "diff too large" });
    else if (files.length >= LIMITS.maxFiles) skipped.push({ path: file.filename, reason: "file limit reached" });
    else if (total + file.patch.length > LIMITS.maxTotalChars) skipped.push({ path: file.filename, reason: "size limit reached" });
    else {
      files.push(parsePatch(file.filename, file.patch));
      total += file.patch.length;
    }
  }
  return { files, skipped };
};

export const filterFindings = (
  findings: FindingInput[],
  files: ParsedFile[],
  minSeverity: Severity
): FindingInput[] => {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const seen = new Set<string>();

  return findings
    .filter((finding) => byPath.get(finding.path)?.commentableLines.has(finding.line))
    .filter((finding) => SEVERITY_RANK[finding.severity] >= SEVERITY_RANK[minSeverity])
    .filter((finding) => {
      const key = `${finding.path}:${finding.line}:${finding.category}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])
    .slice(0, LIMITS.maxComments);
};
