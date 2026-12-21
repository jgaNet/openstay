import { PostgresDatabase } from './PostgresDatabase';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';
import { openEphemeralDatabase } from './ephemeral';

const TABLE = 'CREATE TABLE IF NOT EXISTS things (id TEXT PRIMARY KEY)';

/**
 * What a transaction keeps to itself until it commits (finding F01 of the production hardening audit, docs/adr/0197).
 *
 * The process has one connection: a read made outside a transaction runs on the connection a transaction of another request holds
 * open, and sees what that transaction has not committed; a statement that fails there aborts that transaction, whose commit
 * then fails, and what it wrote is lost: one request's mistake refuses another's write. Each test below states what should hold and is marked `failing`, because it
 * does not hold today: Jest passes it while it fails, and fails it the day it holds — the change that gives each transaction a
 * connection of its own then turns it into an ordinary test.
 */
describe('Isolation between a transaction and the reads beside it (F01, characterization)', () => {
  let database: PostgresDatabase;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    database.declare('things', TABLE);
    await database.migrate();
  });
  afterEach(() => database.close());

  const count = async () => (await database.get<{ n: number }>('SELECT COUNT(*) AS n FROM things'))!.n;

  it.failing('runs a transaction and the reads beside it on two connections', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    const [inside] = await database.all<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    const [beside] = await database.all<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    await writer.rollbackTransaction();

    expect(beside.pid).not.toBe(inside.pid);
  });

  it.failing('never shows a read beside a transaction what that transaction has not committed', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    await database.run("INSERT INTO things VALUES ('uncommitted')");

    const seenBeside = await count();
    await writer.rollbackTransaction();

    expect(seenBeside).toBe(0);
  });

  it.failing('keeps what a transaction commits when a statement beside it fails', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    await database.run("INSERT INTO things VALUES ('kept')");

    await expect(database.get('SELECT * FROM no_such_table')).rejects.toThrow();
    const committed = await writer.commitTransaction().then(
      () => true,
      async () => {
        await writer.rollbackTransaction();
        return false;
      },
    );

    expect(committed).toBe(true);
    expect(await count()).toBe(1);
  });
});
