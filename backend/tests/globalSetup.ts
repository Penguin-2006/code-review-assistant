import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

export default async function setup() {
  if (process.env.TEST_DATABASE_URL) return;

  const dir = await mkdtemp(path.join(os.tmpdir(), "cra-pg-"));
  const port = 55000 + Math.floor(Math.random() * 1000);
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    createPostgresUser: process.platform !== "win32",
    onLog: () => {}
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("review_test");
  process.env.TEST_DATABASE_URL = `postgres://postgres:postgres@localhost:${port}/review_test`;

  return async () => {
    await pg.stop();
    await rm(dir, { recursive: true, force: true });
  };
}
