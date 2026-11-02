import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { Database, openDatabase } from '../database';

/**
 * The PostgreSQL server the tests run against: `DATABASE_URL` when it is set, else the server this environment runs locally.
 * Each test works in a schema of its own on that server, so tests never see one another's rows.
 */
const SERVER_URL = process.env.DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:55432/postgres';

interface TestState {
  schemas: string[];
  fixtures: Database[];
}

// Kept on `globalThis`, which survives the module resets Jest makes between tests of one file.
const state = globalThis as typeof globalThis & { __openstayTests?: TestState };
const tests: TestState = (state.__openstayTests ??= { schemas: [], fixtures: [] });

/** Makes a schema of its own on the test server and answers the URL of the database in it. */
export async function testDatabase(): Promise<string> {
  const schema = `test_${randomUUID().replace(/-/g, '')}`;
  const admin = new pg.Client({ connectionString: SERVER_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
  } finally {
    await admin.end();
  }
  tests.schemas.push(schema);
  const url = new URL(SERVER_URL);
  url.search = `options=${encodeURIComponent(`-c search_path=${schema}`)}`;
  return url.toString();
}

/** Opens the database at `url` for a test to read or prepare it. It is closed after the test. */
export async function openFixture(url: string): Promise<Database> {
  const database = await openDatabase(url);
  tests.fixtures.push(database);
  return database;
}

/** Closes the fixtures opened since the last call, and drops every schema made. Run after each test and at the end of each file. */
export async function cleanUpTestDatabases(): Promise<void> {
  for (const database of tests.fixtures.splice(0)) {
    await database.close();
  }
}

/** Drops the schemas made by the tests of this file. */
export async function dropTestSchemas(): Promise<void> {
  if (tests.schemas.length === 0) {
    return;
  }
  const admin = new pg.Client({ connectionString: SERVER_URL });
  await admin.connect();
  try {
    for (const schema of tests.schemas.splice(0)) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
  } finally {
    await admin.end();
  }
}
