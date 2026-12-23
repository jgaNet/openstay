import { randomUUID } from 'node:crypto';

import { Client } from 'pg';

import type { PostgresDatabase, WriteLocks } from './PostgresDatabase';

/** The server the tests use when nothing says otherwise: the PostgreSQL 16 of this environment. */
const DEFAULT_SERVER = 'postgresql://postgres@127.0.0.1:55432/postgres';

/**
 * The server test databases are created on: `TEST_DATABASE_URL`, else `DATABASE_URL`, else the default.
 * The user must be allowed to create and drop databases.
 */
export function serverUrl(): string {
  return process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || DEFAULT_SERVER;
}

/**
 * Creates a new, empty database of its own on the test server, and returns its URL. Tests that boot
 * the application without a `databaseUrl` get one this way; `openEphemeralDatabase()` opens one.
 * The test run drops them all at its end (jest.teardown.ts, `disposeEphemeralDatabases()`).
 */
export async function createEphemeralUrl(): Promise<string> {
  const name = `akoste_test_${randomUUID().replaceAll('-', '')}`;
  await withAdmin(admin => admin.query(`CREATE DATABASE ${identifier(name)}`));

  const url = new URL(serverUrl());
  url.pathname = `/${name}`;
  return url.toString();
}

/** A new, empty database of its own, opened. The caller constructs its adapters and calls `migrate()`. */
export async function openEphemeralDatabase({
  writeLocks = 'global',
}: { writeLocks?: WriteLocks } = {}): Promise<PostgresDatabase> {
  // Loaded here, not at the top: the test run's teardown imports this file to drop the databases, without the aliases the
  // database's own imports go through.
  const { PostgresDatabase } = await import('./PostgresDatabase');
  return PostgresDatabase.open(await createEphemeralUrl(), { writeLocks });
}

/** A name quoted for PostgreSQL, as `PostgresDatabase` quotes one. */
function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/**
 * Drops every test database on the test server. Run once, when a test run has finished (jest.teardown.ts): the
 * workers and their applications have ended by then, so no connection is cut short.
 */
export async function disposeEphemeralDatabases(): Promise<void> {
  await withAdmin(async admin => {
    const { rows } = await admin.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE datname LIKE 'akoste\\_test\\_%'",
    );
    for (const { datname } of rows) {
      await admin.query(`DROP DATABASE IF EXISTS ${identifier(datname)} WITH (FORCE)`);
    }
  });
}

async function withAdmin(work: (admin: Client) => Promise<unknown>): Promise<void> {
  const admin = new Client({ connectionString: serverUrl() });
  await admin.connect();
  try {
    await work(admin);
  } finally {
    await admin.end();
  }
}

/**
 * Migrates `database` as a database made by an earlier version is migrated (ADR 209): one that has no record of the steps applied to
 * it, so that every declaration and every migration runs again, as at the first start of the version that brought the record. A
 * suite that puts a database in an earlier shape (a table dropped, a row as an older version wrote it) migrates it with this.
 */
export async function migrateAsAnEarlierVersion(database: PostgresDatabase): Promise<void> {
  await database.exec(
    "DO $$ BEGIN IF to_regclass('architecture.schema_steps') IS NOT NULL THEN DELETE FROM architecture.schema_steps; END IF; END $$",
  );
  await database.migrate();
}
