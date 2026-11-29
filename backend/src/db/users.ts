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

export const replaceUserInstallations = async (db: Db, userId: number, installationIds: number[]) => {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM user_installations WHERE user_id = $1", [userId]);
    await client.query(
      `INSERT INTO user_installations (user_id, installation_id)
       SELECT $1, id FROM installations WHERE id = ANY($2::bigint[])`,
      [userId, installationIds]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};
