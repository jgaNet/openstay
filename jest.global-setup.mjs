import { randomUUID } from 'node:crypto';

// The tests share one PostgreSQL database for the run: each test gets a schema of its own in it (see src/testing), and the
// run's schemas are dropped when it ends. TEST_DATABASE_URL, else DATABASE_URL, names the database.
export default function globalSetup() {
  process.env.OPENSTAY_TEST_DATABASE_URL =
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres';
  process.env.OPENSTAY_TEST_RUN = randomUUID().replaceAll('-', '').slice(0, 8);
}
