import { randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * A database of its own for one test suite: created on the server the tests reach (OPENSTAY_TEST_SERVER, by default
 * the PostgreSQL of this environment), named at random, and returned as the URL DATABASE_URL takes. Suites share no
 * state, so they run in parallel.
 */
export async function freshDatabaseUrl(): Promise<string> {
  const server = process.env.OPENSTAY_TEST_SERVER ?? 'postgresql://postgres@127.0.0.1:55432/postgres';
  const name = `openstay_test_${randomBytes(8).toString('hex')}`;
  const admin = new pg.Client({ connectionString: server });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(server);
  url.pathname = `/${name}`;
  return url.toString();
}
