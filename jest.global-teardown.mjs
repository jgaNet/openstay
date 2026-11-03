import { Client } from 'pg';

// Drops the schemas this run made, and no other run's.
export default async function globalTeardown() {
  const base = process.env.OPENSTAY_TEST_DATABASE_URL;
  const run = process.env.OPENSTAY_TEST_RUN;
  if (base === undefined || run === undefined) {
    return;
  }
  const client = new Client({ connectionString: base });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT nspname FROM pg_namespace WHERE nspname LIKE $1', [
      `openstay_test_${run}_%`,
    ]);
    for (const { nspname } of rows) {
      await client.query(`DROP SCHEMA "${nspname}" CASCADE`);
    }
  } finally {
    await client.end();
  }
}
