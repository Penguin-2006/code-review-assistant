# Code Review Assistant

[![CI](https://github.com/Penguin-2006/code-review-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/Penguin-2006/code-review-assistant/actions/workflows/ci.yml)

A GitHub App that reviews pull requests with AI. When a pull request is opened or updated, it reads the diff and posts a review with comments on the exact lines that have bugs, security problems or confusing code. A dashboard shows review history and per-repository settings, and a playground reviews pasted snippets.

**Live:** https://code-review-assistant-bice.vercel.app · **Example reviews:** https://code-review-assistant-bice.vercel.app/demo

> The backend runs on Render's free plan and sleeps when idle. The first request can take up to a minute. Pull requests opened while it sleeps are picked up when it wakes.

## Screenshots

**The bot's review on a pull request**

![Review posted on a GitHub pull request](docs/screenshots/github-pr-review.png)

| Review on the website | Home page |
| --- | --- |
| ![Review detail](docs/screenshots/review-detail.png) | ![Home page](docs/screenshots/home.png) |

## How it works

```
GitHub ──webhook (HMAC-signed)──▶ Express API ──INSERT──▶ PostgreSQL "reviews" table (the job queue)
                                                                   │
                                          worker claims a job with FOR UPDATE SKIP LOCKED
                                                                   ▼
                     GitHub API ◀── one review + inline comments ── Worker ──diff──▶ Groq LLM
```

1. **Webhook.** GitHub sends `pull_request` events. The server checks the `X-Hub-Signature-256` HMAC over the raw body (constant-time compare), stores a review row and replies `202` immediately.
2. **Queue.** The `reviews` table is the job queue. A worker claims the next due row with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1)`, so two workers never take the same job. Failures retry with backoff (3 attempts); rows stuck in `running` after a crash are recovered. A unique key on `(repository, PR, commit)` makes duplicate webhooks harmless, and newer commits supersede queued older ones.
3. **Review.** The worker fetches the changed files, skips lockfiles, build output, binaries and user-ignored paths, and parses each unified diff to know which new-file lines can take a comment. The AI returns JSON that is validated with zod. Findings on lines outside the diff are dropped, the repository's minimum severity is applied, and duplicates are removed before posting.
4. **Post.** One GitHub review with inline comments. If GitHub rejects a comment position (422), the review is posted again with the findings listed in its body.
5. **Catch-up.** On startup and every 15 minutes, the server lists open pull requests and queues any commit it hasn't reviewed, so nothing is lost while the free server sleeps.

## Features

- Automatic reviews on `opened`, `synchronize`, `reopened` and `ready_for_review` (drafts are skipped)
- Sign in with GitHub (OAuth with a state cookie against login CSRF); users only see the repositories they can access on GitHub, and only people with write access can change a repository's settings
- Per-repository settings: on/off, minimum severity, ignore patterns (globs)
- Review history with live status polling, filters, cursor pagination and a retry button for failed reviews
- Public example page showing real reviews from a demo repository
- Playground for pasted snippets, rate-limited per user
- Security headers (helmet, CSP on Vercel), CORS allow-list, request size limits, input validation with zod, parameterised SQL everywhere

## Tech stack

| Part | Technology |
| --- | --- |
| Backend | Node.js, TypeScript, Express 5, PostgreSQL (`pg`, plain SQL migrations), zod |
| GitHub | GitHub App (webhooks, installation tokens via `@octokit/auth-app`), Octokit REST, OAuth |
| AI | Groq (`openai/gpt-oss-120b`) in JSON mode |
| Frontend | React 19, TypeScript, Vite, React Router, TanStack Query, plain CSS |
| Testing | Vitest, Supertest, embedded PostgreSQL, React Testing Library |
| Hosting | Render (API), Vercel (frontend), Neon (PostgreSQL), GitHub Actions (CI) |

## Database

`installations` → `repositories` → `reviews` → `findings`, plus `users`, `user_repositories` (who can see which repository, and who can change its settings) and `snippet_reviews`. Foreign keys cascade, so uninstalling the app removes its data. Migrations live in `backend/migrations` and run automatically at startup inside a transaction, guarded by a PostgreSQL advisory lock.

## Running locally

Requirements: Node.js 22.13+, a PostgreSQL database (a free Neon database works), a Groq API key and a GitHub App (see below).

```bash
cd backend
cp .env.example .env     # fill in the values
npm install
npm run dev              # http://localhost:5000

cd ../frontend
cp .env.example .env
npm install
npm run dev              # http://localhost:5173
```

To receive webhooks on your own computer, point the GitHub App's webhook URL at a tunnel such as `smee.io` or `ngrok`.

### Tests

```bash
cd backend && npm test    # starts a temporary PostgreSQL automatically
cd frontend && npm test
```

Backend tests use a real PostgreSQL database (to test constraints, cascades and `SKIP LOCKED`) with fake GitHub and AI clients passed in through dependency injection.

### GitHub App settings

- Webhook URL: `https://<backend>/api/webhooks/github`, with a webhook secret
- Callback URL: `https://<backend>/api/auth/github/callback`
- Repository permissions: Pull requests (read and write), Contents (read), Metadata (read)
- Subscribe to events: Pull request

## Project structure

```
backend/
  migrations/          SQL schema
  src/
    index.ts           startup: config, migrations, worker, catch-up, server
    app.ts             Express app (routes, security middleware, errors)
    config.ts          environment variables checked with zod
    db/                connection pool, migration runner, queries
    github/            GitHub API client, webhook signature check, event handling
    review/            diff parser, file and finding filters, AI client, worker, catch-up
    auth/              GitHub OAuth and session tokens
    routes/            webhooks, auth, repos, reviews, playground, public
  tests/
frontend/
  src/
    api/               typed API client
    components/        navbar, badges, finding list, loading and error states
    pages/             home, dashboard, settings, reviews, review detail, playground, examples
    test/
```

## License

MIT
