import { createHash } from 'node:crypto';
import { Client } from 'pg';

/**
 * The PostgreSQL databases the specs boot the application on. A test's temporary directory names its database, so a
 * stop and a start within one test (a restart) find the same database, and every test starts on an empty one. The
 * server is TEST_DATABASE_URL (set by jest.config.js); the databases are named for the run (OPENSTAY_TEST_RUN), and the
 * global teardown drops them.
 */
const RUN_PREFIX = () => `openstay_test_${process.env.OPENSTAY_TEST_RUN ?? 'local'}_`;

export async function databaseFor(dir: string): Promise<string> {
  const base = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:55432/postgres');
  const name = RUN_PREFIX() + createHash('sha1').update(dir).digest('hex').slice(0, 16);

  const admin = new Client({ connectionString: base.toString() });
  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(base.toString());
  url.pathname = `/${name}`;
  return url.toString();
}
