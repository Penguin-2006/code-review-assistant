import type { Finding, Meta, Repository, Review, ReviewPage, ReviewStatus, Severity, Snippet, User } from "./types";

export const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:5000/api").replace(/\/$/, "");

const TOKEN_KEY = "cra_token";

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      console.warn("Could not save your sign-in in this browser; you'll need to sign in again next visit.");
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      console.warn("Could not clear the saved sign-in from this browser.");
    }
  }
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const unauthorizedListeners = new Set<() => void>();
export const onUnauthorized = (listener: () => void) => {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
};

export const request = async <T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> => {
  const token = tokenStore.get();
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }

  const data = (await response.json().catch(() => ({}))) as { message?: string };
  if (!response.ok) {
    if (response.status === 401 && token) unauthorizedListeners.forEach((listener) => listener());
    throw new ApiError(data.message ?? `Request failed (${response.status})`, response.status);
  }
  return data as T;
};

const query = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
};

export const api = {
  signInUrl: () => `${API_URL}/auth/github`,
  meta: () => request<Meta>("/meta"),
  me: () => request<{ user: User }>("/auth/me"),

  repositories: () => request<{ repositories: Repository[] }>("/repos"),
  updateRepository: (id: number, changes: Partial<{ enabled: boolean; min_severity: Severity; ignore_paths: string[] }>) =>
    request<{ repository: Repository }>(`/repos/${id}`, { method: "PATCH", body: changes }),

  reviews: (filters: { repository?: number; status?: ReviewStatus | ""; before?: number }) =>
    request<ReviewPage>(`/reviews${query({ ...filters, limit: 20 })}`),
  reviewStats: () => request<{ counts: Record<ReviewStatus, number> }>("/reviews/stats"),
  review: (id: number) => request<{ review: Review; findings: Finding[] }>(`/reviews/${id}`),
  retryReview: (id: number) => request<{ review: Review }>(`/reviews/${id}/retry`, { method: "POST" }),

  demoReviews: () => request<{ repository: string | null; reviews: Review[] }>("/demo/reviews"),
  demoReview: (id: number) => request<{ review: Review; findings: Finding[] }>(`/demo/reviews/${id}`),

  reviewSnippet: (input: { language: string; code: string }) =>
    request<{ snippet: Snippet }>("/playground", { method: "POST", body: input }),
  snippetHistory: () => request<{ snippets: Snippet[] }>("/playground/history")
};
