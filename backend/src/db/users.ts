import type { Db } from "./pool.js";
import type { User } from "./types.js";

export const upsertUser = async (db: Db, user: User): Promise<User> =>
  (
    await db.query<User>(
      `INSERT INTO users (id, login, avatar_url)
       VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE
         SET login = EXCLUDED.login, avatar_url = EXCLUDED.avatar_url, last_login_at = now()
       RETURNING id, login, avatar_url`,
      [user.id, user.login, user.avatar_url]
    )
  ).rows[0]!;

export const getUser = async (db: Db, id: number): Promise<User | null> =>
  (await db.query<User>("SELECT id, login, avatar_url FROM users WHERE id = $1", [id])).rows[0] ?? null;

export const replaceUserRepositories = async (db: Db, userId: number, repositories: { id: number; canWrite: boolean }[]) => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM user_repositories WHERE user_id = $1", [userId]);
    await client.query(
      `INSERT INTO user_repositories (user_id, repository_id, can_write)
       SELECT $1, r.id, bool_or(a.can_write)
         FROM unnest($2::bigint[], $3::boolean[]) AS a(id, can_write)
         JOIN repositories r ON r.id = a.id
        GROUP BY r.id`,
      [userId, repositories.map((repo) => repo.id), repositories.map((repo) => repo.canWrite)]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
