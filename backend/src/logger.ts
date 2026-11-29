const silent = process.env.NODE_ENV === "test";

const write = (level: "info" | "warn" | "error", message: string, extra?: unknown) => {
  if (silent) return;
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message}`;
  const detail = extra instanceof Error ? extra.message : extra;
  const out = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  if (detail === undefined) out(line);
  else out(line, detail);
};

export const logger = {
  info: (message: string, extra?: unknown) => write("info", message, extra),
  warn: (message: string, extra?: unknown) => write("warn", message, extra),
  error: (message: string, extra?: unknown) => write("error", message, extra)
};

export type Logger = typeof logger;
