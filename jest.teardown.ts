import { disposeEphemeralDatabases } from './src/Architecture/Infrastructure/Postgres/ephemeral';

// Once every test file has finished, the test databases of the run are dropped (docs/adr/0044-the-state-is-kept-in-postgresql.md).
export default async function teardown(): Promise<void> {
  await disposeEphemeralDatabases();
}
