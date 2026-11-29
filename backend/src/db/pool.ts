import pg from "pg";

pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export type Db = pg.Pool;

export const createPool = (connectionString: string): Db =>
  new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30000
  });
