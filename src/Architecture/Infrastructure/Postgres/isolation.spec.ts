import { PostgresDatabase } from './PostgresDatabase';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';
import { openEphemeralDatabase } from './ephemeral';

const TABLE = 'CREATE TABLE IF NOT EXISTS things (id TEXT PRIMARY KEY)';

/**
 * What a transaction keeps to itself until it commits (finding F01 of the production hardening audit, ADR 198, ADR 204).
 *
 * A transaction holds a connection of its own, and its statements run there when they run within it; a read or a write made beside
 * it takes another connection: it sees what is committed and never what the transaction has not, and a statement that fails beside
 * it fails alone. The tests were written before the change, marked `failing` while the process had one connection; the change
 * that gave each transaction its own made them ordinary tests, its statements now run within the unit of work.
 */
describe('Isolation between a transaction and the reads beside it (F01)', () => {
  let database: PostgresDatabase;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    database.declare('things', TABLE);
    await database.migrate();
  });
  afterEach(() => database.close());

  const count = async () => (await database.get<{ n: number }>('SELECT COUNT(*) AS n FROM things'))!.n;
  const pid = async () => (await database.all<{ pid: number }>('SELECT pg_backend_pid() AS pid'))[0].pid;

  it('runs a transaction and the reads beside it on two connections', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    const inside = await writer.within(pid);
    const beside = await pid();
    await writer.rollbackTransaction();

    expect(beside).not.toBe(inside);
  });

  it('never shows a read beside a transaction what that transaction has not committed, and shows it once committed', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    await writer.within(() => database.run("INSERT INTO things VALUES ('uncommitted')"));
    expect(await writer.within(count)).toBe(1);

    const seenBeside = await count();
    await writer.rollbackTransaction();
    expect(seenBeside).toBe(0);
    expect(await count()).toBe(0);

    const committer = new PostgresUnitOfWork(database);
    await committer.beginTransaction();
    await committer.within(() => database.run("INSERT INTO things VALUES ('committed')"));
    await committer.commitTransaction();
    expect(await count()).toBe(1);
  });

  it('keeps what a transaction commits when a statement beside it fails', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    await writer.within(() => database.run("INSERT INTO things VALUES ('kept')"));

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

  /** Every connection the pool opened waits idle again: none is left held by a transaction that ended. */
  const settled = () => {
    const { total, idle, waiting } = database.connections;
    return { held: total - idle, waiting };
  };

  it('gives the connection back when a statement within the transaction fails, and rolls it back', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    await writer.within(() => database.run("INSERT INTO things VALUES ('undone')"));
    await expect(writer.within(() => database.get('SELECT * FROM no_such_table'))).rejects.toThrow();
    await writer.rollbackTransaction();

    expect(settled()).toEqual({ held: 0, waiting: 0 });
    expect(await count()).toBe(0);
  });

  it('destroys a connection the server cut during a transaction, and serves the next transaction on another', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    const cut = await writer.within(pid);
    await database.autonomous('SELECT pg_terminate_backend(?)', cut);

    await expect(writer.within(() => database.run("INSERT INTO things VALUES ('lost')"))).rejects.toThrow();
    await writer.rollbackTransaction();
    expect(settled()).toEqual({ held: 0, waiting: 0 });

    const next = new PostgresUnitOfWork(database);
    await next.beginTransaction();
    expect(await next.within(pid)).not.toBe(cut);
    await next.within(() => database.run("INSERT INTO things VALUES ('kept')"));
    await next.commitTransaction();
    expect(await count()).toBe(1);
  });

  it('runs a task started within a transaction and still running after it ended on a connection of its own, never on the one given back', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    let later!: Promise<number>;
    const inside = await writer.within(async () => {
      later = new Promise(resolve => setTimeout(resolve, 50)).then(pid);
      return pid();
    });
    await writer.commitTransaction();

    const other = new PostgresUnitOfWork(database);
    await other.beginTransaction();
    const otherPid = await other.within(pid);
    const laterPid = await later;
    await other.rollbackTransaction();

    expect(laterPid).not.toBe(otherPid);
    expect(inside).not.toBe(undefined);
    expect(settled()).toEqual({ held: 0, waiting: 0 });
  });

  it('serves many reads at once beside a transaction, each on a connection of the pool, and gives each back', async () => {
    const writer = new PostgresUnitOfWork(database);
    await writer.beginTransaction();
    await writer.within(() => database.run("INSERT INTO things VALUES ('uncommitted')"));

    const seen = await Promise.all(Array.from({ length: 25 }, count));
    await writer.commitTransaction();

    expect(seen.every(n => n === 0)).toBe(true);
    expect(settled()).toEqual({ held: 0, waiting: 0 });
    expect(await count()).toBe(1);
  });
});
