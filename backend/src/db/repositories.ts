import type { Db } from "./pool.js";
import type { Installation, Repository, Severity } from "./types.js";

export const upsertInstallation = (
  db: Db,
  installation: { id: number; account_login: string; account_type: string }
) =>
  db.query(
    `INSERT INTO installations (id, account_login, account_type)
     VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE
       SET account_login = EXCLUDED.account_login,
           account_type  = EXCLUDED.account_type,
           suspended     = false`,
    [installation.id, installation.account_login, installation.account_type]
  );

export const setInstallationSuspended = (db: Db, id: number, suspended: boolean) =>
  db.query("UPDATE installations SET suspended = $2 WHERE id = $1", [id, suspended]);

export const deleteInstallation = (db: Db, id: number) =>
  db.query("DELETE FROM installations WHERE id = $1", [id]);

export const upsertRepository = (
  db: Db,
  repo: { id: number; installation_id: number; full_name: string; private: boolean }
) =>
  db.query(
    `INSERT INTO repositories (id, installation_id, full_name, private)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE
       SET installation_id = EXCLUDED.installation_id,
           full_name       = EXCLUDED.full_name,
           private         = EXCLUDED.private`,
    [repo.id, repo.installation_id, repo.full_name, repo.private]
  );

export const deleteRepositories = (db: Db, ids: number[]) =>
  db.query("DELETE FROM repositories WHERE id = ANY($1::bigint[])", [ids]);

export const getRepository = async (db: Db, id: number): Promise<Repository | null> =>
  (await db.query<Repository>("SELECT * FROM repositories WHERE id = $1", [id])).rows[0] ?? null;

export const getRepositoryByFullName = async (db: Db, fullName: string): Promise<Repository | null> =>
  (await db.query<Repository>("SELECT * FROM repositories WHERE lower(full_name) = lower($1)", [fullName])).rows[0] ??
  null;

export const listRepositoriesForUser = async (db: Db, userId: number) =>
  (
    await db.query<Repository & { account_login: string; review_count: number; last_review_at: Date | null }>(
      `SELECT r.*, i.account_login,
              COUNT(rv.id)::int AS review_count,
              MAX(rv.created_at) AS last_review_at
         FROM repositories r
         JOIN installations i       ON i.id = r.installation_id
         JOIN user_installations ui ON ui.installation_id = r.installation_id AND ui.user_id = $1
         LEFT JOIN reviews rv       ON rv.repository_id = r.id
        GROUP BY r.id, i.account_login
        ORDER BY r.full_name`,
      [userId]
    )
  ).rows;

export const userCanAccessRepository = async (db: Db, userId: number, repositoryId: number) =>
  (
    await db.query(
      `SELECT 1 FROM repositories r
         JOIN user_installations ui ON ui.installation_id = r.installation_id
        WHERE r.id = $1 AND ui.user_id = $2`,
      [repositoryId, userId]
    )
  ).rowCount === 1;

export const updateRepositorySettings = async (
  db: Db,
  id: number,
  settings: { enabled: boolean; min_severity: Severity; ignore_paths: string[] }
): Promise<Repository | null> =>
  (
    await db.query<Repository>(
      `UPDATE repositories
          SET enabled = $2, min_severity = $3, ignore_paths = $4
        WHERE id = $1
        RETURNING *`,
      [id, settings.enabled, settings.min_severity, settings.ignore_paths]
    )
  ).rows[0] ?? null;

export const listActiveRepositories = async (db: Db) =>
  (
    await db.query<Repository>(
      `SELECT r.* FROM repositories r
         JOIN installations i ON i.id = r.installation_id
        WHERE r.enabled AND NOT i.suspended`
    )
  ).rows;

export const getInstallation = async (db: Db, id: number): Promise<Installation | null> =>
  (await db.query<Installation>("SELECT * FROM installations WHERE id = $1", [id])).rows[0] ?? null;

export const listAccessibleRepositoryIds = async (db: Db, userId: number): Promise<number[]> =>
  (
    await db.query<{ id: number }>(
      `SELECT r.id FROM repositories r
         JOIN user_installations ui ON ui.installation_id = r.installation_id
        WHERE ui.user_id = $1`,
      [userId]
    )
  ).rows.map((row) => row.id);
