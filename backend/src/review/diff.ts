export interface ParsedFile {
  path: string;
  commentableLines: Set<number>;
  addedLines: Set<number>;
  numbered: string;
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export const parsePatch = (path: string, patch: string): ParsedFile => {
  const commentableLines = new Set<number>();
  const addedLines = new Set<number>();
  const output: string[] = [];
  let newLine = 0;
  let inHunk = false;

  for (const line of patch.split("\n")) {
    const header = HUNK_HEADER.exec(line);
    if (header) {
      newLine = Number(header[1]);
      inHunk = true;
      output.push(line);
      continue;
    }
    if (!inHunk || line.startsWith("\\")) continue;

    if (line.startsWith("+")) {
      commentableLines.add(newLine);
      addedLines.add(newLine);
      output.push(`${newLine} + ${line.slice(1)}`);
      newLine += 1;
    } else if (line.startsWith("-")) {
      output.push(`    - ${line.slice(1)}`);
    } else {
      commentableLines.add(newLine);
      output.push(`${newLine}   ${line.slice(1)}`);
      newLine += 1;
    }
  }

  return { path, commentableLines, addedLines, numbered: output.join("\n") };
};
