CREATE TABLE installations (
  id            BIGINT PRIMARY KEY,
  account_login TEXT NOT NULL,
  account_type  TEXT NOT NULL,
  suspended     BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE repositories (
  id              BIGINT PRIMARY KEY,
  installation_id BIGINT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  full_name       TEXT NOT NULL,
  private         BOOLEAN NOT NULL DEFAULT false,
  enabled         BOOLEAN NOT NULL DEFAULT true,
  min_severity    TEXT NOT NULL DEFAULT 'low' CHECK (min_severity IN ('low', 'medium', 'high')),
  ignore_paths    TEXT[] NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX repositories_installation_idx ON repositories (installation_id);
CREATE UNIQUE INDEX repositories_full_name_idx ON repositories (lower(full_name));

CREATE TABLE users (
  id            BIGINT PRIMARY KEY,
  login         TEXT NOT NULL,
  avatar_url    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_installations (
  user_id         BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  installation_id BIGINT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, installation_id)
);
CREATE INDEX user_installations_installation_idx ON user_installations (installation_id);

CREATE TABLE reviews (
  id               BIGSERIAL PRIMARY KEY,
  repository_id    BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  pr_number        INTEGER NOT NULL,
  pr_title         TEXT NOT NULL,
  pr_url           TEXT NOT NULL,
  pr_author        TEXT,
  head_sha         TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued', 'running', 'completed', 'failed', 'skipped')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  run_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at        TIMESTAMPTZ,
  summary          TEXT,
  error            TEXT,
  files_reviewed   INTEGER,
  github_review_id BIGINT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at     TIMESTAMPTZ,
  UNIQUE (repository_id, pr_number, head_sha)
);

CREATE INDEX reviews_queue_idx ON reviews (run_at, id) WHERE status = 'queued';
CREATE INDEX reviews_repository_created_idx ON reviews (repository_id, created_at DESC);

CREATE TABLE findings (
  id         BIGSERIAL PRIMARY KEY,
  review_id  BIGINT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  path       TEXT NOT NULL,
  line       INTEGER NOT NULL CHECK (line > 0),
  severity   TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
  category   TEXT NOT NULL CHECK (category IN ('bug', 'security', 'performance', 'style', 'complexity')),
  message    TEXT NOT NULL,
  suggestion TEXT
);
CREATE INDEX findings_review_idx ON findings (review_id);

CREATE TABLE snippet_reviews (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language   TEXT NOT NULL,
  code       TEXT NOT NULL,
  summary    TEXT NOT NULL,
  findings   JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX snippet_reviews_user_created_idx ON snippet_reviews (user_id, created_at DESC);
