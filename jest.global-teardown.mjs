// Drops the PostgreSQL databases the run created for its specs (see src/Architecture/Infrastructure/Postgres/testDatabase.ts).
import pg from 'pg';

export default async function globalTeardown() {
  const base = process.env.TEST_DATABASE_URL;
  const run = process.env.OPENSTAY_TEST_RUN;
  if (!base || !run) return;

  const admin = new pg.Client({ connectionString: base });
  await admin.connect();
  try {
    const { rows } = await admin.query('SELECT datname FROM pg_database WHERE datname LIKE $1', [
      `openstay_test_${run}_%`,
    ]);
    for (const { datname } of rows) await admin.query(`DROP DATABASE ${datname} WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}
