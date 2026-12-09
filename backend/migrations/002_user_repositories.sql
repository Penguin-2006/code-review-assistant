CREATE TABLE user_repositories (
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repository_id BIGINT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  can_write     BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, repository_id)
);
CREATE INDEX user_repositories_repository_idx ON user_repositories (repository_id);

DROP TABLE user_installations;