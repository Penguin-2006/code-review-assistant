import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { groupByPath, timeAgo } from "../hooks/format";
import { AuthCallback } from "../pages/AuthCallback";
import { Dashboard } from "../pages/Dashboard";
import { Home } from "../pages/Home";
import { Playground } from "../pages/Playground";
import { RepoSettings } from "../pages/RepoSettings";
import { ReviewDetail } from "../pages/ReviewDetail";
import { Reviews } from "../pages/Reviews";
import { Navbar } from "../components/Navbar";
import { me, mockApi, renderAt, review } from "./utils";

const meta = { appUrl: "https://github.com/apps/bot", installUrl: "https://github.com/apps/bot/installations/new", demoRepository: null };
const repo = { id: 10, installation_id: 1, full_name: "acme/app", private: false, enabled: true, min_severity: "low", ignore_paths: ["docs/**"], account_login: "acme", review_count: 3, last_review_at: null };
const stats = { counts: { queued: 1, running: 0, completed: 3, failed: 0, skipped: 0 } };

describe("format helpers", () => {
  it("describes how long ago something happened", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    expect(timeAgo("2026-01-10T11:59:30Z", now)).toBe("just now");
    expect(timeAgo("2026-01-10T11:15:00Z", now)).toBe("45 min ago");
    expect(timeAgo("2026-01-10T07:00:00Z", now)).toBe("5 h ago");
    expect(timeAgo("2026-01-07T12:00:00Z", now)).toBe("3 d ago");
  });

  it("groups items by file in first-seen order", () => {
    expect(groupByPath([{ path: "b" }, { path: "a" }, { path: "b" }]).map(([p, items]) => [p, items.length])).toEqual([["b", 2], ["a", 1]]);
  });
});

describe("signing in", () => {
  it("stores the token from the address and opens the dashboard", async () => {
    mockApi({ "GET /auth/me": me });
    renderAt(<AuthCallback />, { path: "/auth/callback", route: "/auth/callback#token=abc.def.ghi" });
    await waitFor(() => expect(screen.getAllByTestId("location").at(-1)).toHaveTextContent("/dashboard"));
    expect(localStorage.getItem("cra_token")).toBe("abc.def.ghi");
  });

  it("shows the error the server sent back", () => {
    mockApi({});
    renderAt(<AuthCallback />, { path: "/auth/callback", route: "/auth/callback#error=GitHub+sign-in+was+cancelled." });
    expect(screen.getByRole("alert")).toHaveTextContent("GitHub sign-in was cancelled.");
    expect(localStorage.getItem("cra_token")).toBeNull();
  });

  it("sends signed-out visitors away from private pages", () => {
    mockApi({});
    renderAt(<ProtectedRoute />, { path: "/dashboard", route: "/dashboard" });
    expect(screen.getAllByTestId("location").at(-1)).toHaveTextContent(/^\/$/);
  });

  it("signs out when the server rejects the saved token", async () => {
    mockApi({ "GET /auth/me": () => ({ status: 401, body: { message: "Please sign in" } }) });
    renderAt(<Navbar />, { token: "expired" });
    expect(await screen.findByRole("link", { name: "Sign in with GitHub" })).toHaveAttribute("href", "http://localhost:5000/api/auth/github");
    expect(localStorage.getItem("cra_token")).toBeNull();
  });
});

describe("home page", () => {
  it("links to the GitHub App installation", async () => {
    mockApi({ "GET /meta": meta });
    renderAt(<Home />);
    expect(await screen.findByRole("link", { name: "Install on GitHub" })).toHaveAttribute("href", meta.installUrl);
  });
});

describe("dashboard", () => {
  it("explains how to start when there are no repositories", async () => {
    mockApi({ "GET /auth/me": me, "GET /repos": { repositories: [] }, "GET /reviews/stats": stats, "GET /reviews?limit=20": { reviews: [], nextCursor: null }, "GET /meta": meta });
    renderAt(<Dashboard />, { token: "t" });
    expect(await screen.findByText("No repositories yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "sign in again" })).toHaveAttribute("href", "http://localhost:5000/api/auth/github");
  });

  it("lists repositories, counts and recent reviews, sending the token", async () => {
    const calls = mockApi({ "GET /auth/me": me, "GET /repos": { repositories: [repo] }, "GET /reviews/stats": stats, "GET /reviews?limit=20": { reviews: [review()], nextCursor: null }, "GET /meta": meta });
    renderAt(<Dashboard />, { token: "t" });
    expect(await screen.findByRole("link", { name: "acme/app" })).toHaveAttribute("href", "/reviews?repository=10");
    expect(await screen.findByRole("link", { name: "acme/app#7 Add search" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /3\s*completed/i })).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/repos")?.auth).toBe("Bearer t");
  });
});

describe("repository settings", () => {
  it("saves the settings with one ignore pattern per line", async () => {
    const calls = mockApi({
      "GET /auth/me": me,
      "GET /repos": { repositories: [repo] },
      "PATCH /repos/10": (body) => ({ body: { repository: { ...repo, ...(body as object) } } })
    });
    renderAt(<RepoSettings />, { path: "/repos/:id", route: "/repos/10", token: "t" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox"));
    await user.selectOptions(screen.getByRole("combobox"), "high");
    const textarea = screen.getByRole("textbox");
    await user.clear(textarea);
    await user.type(textarea, "docs/**{enter}{enter}  **/*.md  ");
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ enabled: false, min_severity: "high", ignore_paths: ["docs/**", "**/*.md"] });
  });

  it("says so when the repository isn't visible", async () => {
    mockApi({ "GET /auth/me": me, "GET /repos": { repositories: [] } });
    renderAt(<RepoSettings />, { path: "/repos/:id", route: "/repos/99", token: "t" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Repository not found.");
  });
});

describe("reviews list", () => {
  it("loads more with the cursor and filters by status through the URL", async () => {
    const calls = mockApi({
      "GET /auth/me": me,
      "GET /repos": { repositories: [repo] },
      "GET /reviews?limit=20": { reviews: [review({ id: 2, pr_number: 2 })], nextCursor: 2 },
      "GET /reviews?before=2&limit=20": { reviews: [review({ id: 1, pr_number: 1 })], nextCursor: null },
      "GET /reviews?status=failed&limit=20": { reviews: [], nextCursor: null }
    });
    renderAt(<Reviews />, { path: "/reviews", route: "/reviews", token: "t" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: "acme/app#1" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Status"), "failed");
    expect(await screen.findByText("No reviews match these filters.")).toBeInTheDocument();
    expect(screen.getAllByTestId("location").at(-1)).toHaveTextContent("/reviews?status=failed");
    expect(calls.some((c) => c.path === "/reviews?status=failed&limit=20")).toBe(true);
  });
});

describe("review detail", () => {
  const findings = [
    { id: 1, path: "src/a.ts", line: 4, severity: "high", category: "security", message: "SQL injection", suggestion: "Use parameters" },
    { id: 2, path: "src/b.ts", line: 9, severity: "low", category: "style", message: "Long function", suggestion: null }
  ];

  it("shows the summary and each comment linked to its line on GitHub", async () => {
    mockApi({ "GET /auth/me": me, "GET /reviews/1": { review: review(), findings } });
    renderAt(<ReviewDetail />, { path: "/reviews/:id", route: "/reviews/1", token: "t" });
    expect(await screen.findByText("Adds a search endpoint.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "src/a.ts" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "line 4" })[0]).toHaveAttribute("href", "https://github.com/acme/app/blob/abcdef1234567/src/a.ts#L4");
    expect(screen.getByText(/Use parameters/)).toBeInTheDocument();
  });

  it("lets the user retry a failed review", async () => {
    let status = "failed";
    const calls = mockApi({
      "GET /auth/me": me,
      "GET /reviews/1": () => ({ body: { review: review({ status: status as "failed", error: "Groq timed out" }), findings: [] } }),
      "POST /reviews/1/retry": () => {
        status = "queued";
        return { status: 202, body: { review: review({ status: "queued" }) } };
      }
    });
    renderAt(<ReviewDetail />, { path: "/reviews/:id", route: "/reviews/1", token: "t" });
    expect(await screen.findByText("Groq timed out")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry review" }));
    expect(await screen.findByText("Waiting for the worker…")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(true);
  });

  it("shows public examples without a retry button", async () => {
    mockApi({ "GET /demo/reviews/1": { review: review({ status: "failed", error: "x" }), findings: [] } });
    renderAt(<ReviewDetail demo />, { path: "/demo/:id", route: "/demo/1" });
    expect(await screen.findByText("x")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry review" })).not.toBeInTheDocument();
  });
});

describe("playground", () => {
  it("reviews pasted code and shows each finding with its line", async () => {
    const calls = mockApi({
      "GET /auth/me": me,
      "GET /playground/history": { snippets: [] },
      "POST /playground": (body) => ({
        status: 201,
        body: {
          snippet: {
            id: 1,
            ...(body as object),
            summary: "Uses eval on user input.",
            findings: [{ line: 2, severity: "high", category: "security", message: "Avoid eval", suggestion: "Use JSON.parse" }],
            created_at: new Date().toISOString()
          }
        }
      })
    });
    renderAt(<Playground />, { token: "t" });
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Review code" });
    expect(button).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Language"), "python");
    await user.type(screen.getByLabelText("Code"), "x = 1{enter}eval(input())");
    await user.click(button);
    const result = await screen.findByRole("region", { name: "Review result" });
    expect(within(result).getByText("Uses eval on user input.")).toBeInTheDocument();
    expect(within(result).getByText("eval(input())")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ language: "python", code: "x = 1\neval(input())" });
  });

  it("shows the server's message when the limit is reached", async () => {
    mockApi({
      "GET /auth/me": me,
      "GET /playground/history": { snippets: [] },
      "POST /playground": () => ({ status: 429, body: { message: "You've reached the limit of 10 reviews per 10 minutes." } })
    });
    renderAt(<Playground />, { token: "t" });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Code"), "x");
    await user.click(screen.getByRole("button", { name: "Review code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("limit of 10 reviews");
  });
});
