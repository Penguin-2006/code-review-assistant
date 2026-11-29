import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { vi } from "vitest";
import { AuthProvider } from "../components/AuthProvider";
import type { Review } from "../api/types";

type Handler = (body: unknown) => { status?: number; body: unknown };

export const mockApi = (routes: Record<string, Handler | object>) => {
  const calls: { method: string; path: string; body: unknown; auth: string | null }[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url);
    const path = pathname.replace(/^\/api/, "") + search;
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ method, path, body, auth: headers.Authorization ?? null });
    const route = routes[`${method} ${path}`] ?? routes[`${method} ${pathname.replace(/^\/api/, "")}`];
    if (!route) return new Response(JSON.stringify({ message: `No mock for ${method} ${path}` }), { status: 404 });
    const result = typeof route === "function" ? (route as Handler)(body) : { body: route };
    return new Response(JSON.stringify(result.body), { status: result.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
};

export function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

export const renderAt = (ui: ReactElement, { path = "/", route = "/", token }: { path?: string; route?: string; token?: string } = {}) => {
  if (token) localStorage.setItem("cra_token", token);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <Routes>
            <Route path={path} element={ui} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
          <LocationProbe />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

export const me = { user: { id: 1, login: "octocat", avatar_url: null } };

export const review = (overrides: Partial<Review> = {}): Review => ({
  id: 1,
  repository_id: 10,
  full_name: "acme/app",
  pr_number: 7,
  pr_title: "Add search",
  pr_url: "https://github.com/acme/app/pull/7",
  pr_author: "mona",
  head_sha: "abcdef1234567",
  status: "completed",
  attempts: 1,
  summary: "Adds a search endpoint.",
  error: null,
  files_reviewed: 2,
  github_review_id: 5,
  created_at: new Date().toISOString(),
  completed_at: new Date().toISOString(),
  finding_count: 2,
  ...overrides
});
