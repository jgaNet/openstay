import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Database } from './database';

/**
 * The PostgreSQL database the tests run on. `TEST_DATABASE_URL`, or else `DATABASE_URL`, names it; without either, the
 * server this environment provides answers at its default address.
 */
const ADMIN_URL =
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres';

/** A schema of its own on the test database: one test's application keeps its state there, and no other test's. */
export interface TestDatabase {
  /** The connection string an application is started with (`databaseUrl`). */
  readonly url: string;
  /** Drops the schema, and everything in it. */
  drop(): Promise<void>;
}

/** Creates an empty schema on the test database, and returns the connection string that keeps to it. */
export async function newTestDatabase(): Promise<TestDatabase> {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
  } finally {
    await admin.end();
  }
  const address = new URL(ADMIN_URL);
  address.searchParams.set('options', `-c search_path=${schema}`);
  return {
    url: address.toString(),
    async drop() {
      const pool = new Pool({ connectionString: ADMIN_URL, max: 1 });
      try {
        await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await pool.end();
      }
    },
  };
}

/** Runs `work` on its own connection to the database at `url`, which is closed afterwards. */
export async function withConnection<T>(url: string, work: (database: Database) => Promise<T>): Promise<T> {
  const database = new Database(url);
  try {
    return await work(database);
  } finally {
    await database.close();
  }
}
