import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

let created = 0;

/**
 * A connection string to a schema of its own in the test database, made empty, so that a test starts on a database with
 * no tables. The test run's database and name come from the jest global setup (see jest.global-setup.mjs), and its
 * schemas are dropped when the run ends (see jest.global-teardown.mjs).
 */
export async function testDatabaseUrl(): Promise<string> {
  const base = process.env.OPENSTAY_TEST_DATABASE_URL;
  const run = process.env.OPENSTAY_TEST_RUN;
  if (base === undefined || run === undefined) {
    throw new Error('the tests run under jest, whose global setup names their database');
  }
  created += 1;
  const schema = `openstay_test_${run}_${created}_${randomUUID().slice(0, 8)}`;
  const admin = new Client({ connectionString: base });
  await admin.connect();
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.toString();
}
