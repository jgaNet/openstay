import { Event } from '@Architecture/Domain';

import { PostgresDatabase, toPositional } from './PostgresDatabase';
import { PostgresOutbox } from './PostgresOutbox';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';
import { createEphemeralUrl, openEphemeralDatabase } from './ephemeral';

const TABLE = 'CREATE TABLE IF NOT EXISTS things (id TEXT PRIMARY KEY)';

describe('PostgresUnitOfWork', () => {
  let database: PostgresDatabase;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    database.declare('things', TABLE);
    await database.migrate();
  });
  afterEach(() => database.close());

  const count = async () => (await database.get<{ n: number }>('SELECT COUNT(*) AS n FROM things'))!.n;

  it('keeps what a commit made and nothing a rollback undid', async () => {
    const committed = new PostgresUnitOfWork(database);
    await committed.beginTransaction();
    await committed.within(() => database.run("INSERT INTO things VALUES ('kept')"));
    await committed.commitTransaction();

    const rolledBack = new PostgresUnitOfWork(database);
    await rolledBack.beginTransaction();
    await rolledBack.within(() => database.run("INSERT INTO things VALUES ('undone')"));
    await rolledBack.rollbackTransaction();

    expect(await count()).toBe(1);
  });

  it('tells its observer how long each write transaction waited for the write lock and held it, and how it ended (ADR 211)', async () => {
    const seen: string[] = [];
    database.observe({
      transactionBegan: waited => seen.push(waited >= 0 ? 'began' : 'negative wait'),
      transactionEnded: (held, outcome) => seen.push(held >= 0 ? outcome : 'negative hold'),
    });

    const committed = new PostgresUnitOfWork(database);
    await committed.beginTransaction();
    await committed.commitTransaction();
    const rolledBack = new PostgresUnitOfWork(database);
    await rolledBack.beginTransaction();
    await rolledBack.rollbackTransaction();

    expect(seen).toEqual(['began', 'committed', 'began', 'rolled back']);
  });

  it('keeps what an autonomous statement wrote when the transaction around it rolls back, without waiting for its turn (ADR 159)', async () => {
    const refused = new PostgresUnitOfWork(database);
    await refused.beginTransaction();
    // Made within the transaction, as a refused command makes it: the autonomous statement leaves the transaction all the same.
    const [row] = await refused.within(async () => {
      await database.run("INSERT INTO things VALUES ('undone')");
      return database.autonomous<{ id: string }>("INSERT INTO things VALUES ('counted') RETURNING id");
    });
    expect(row).toEqual({ id: 'counted' });
    await refused.rollbackTransaction();

    expect(await database.all<{ id: string }>('SELECT id FROM things')).toEqual([{ id: 'counted' }]);
  });

  it('gives one transaction at a time: a second waits for the first to end', async () => {
    const first = new PostgresUnitOfWork(database);
    const second = new PostgresUnitOfWork(database);
    await first.beginTransaction();

    let secondBegan = false;
    const waiting = second.beginTransaction().then(() => (secondBegan = true));
    await Promise.resolve();
    expect(secondBegan).toBe(false);

    await first.commitTransaction();
    await waiting;
    expect(secondBegan).toBe(true);
    await second.rollbackTransaction();
  });

  it("records a subscriber's handling of a message once, in the transaction that records it", async () => {
    const unitOfWork = new PostgresUnitOfWork(database);
    const receive = () => unitOfWork.within(() => unitOfWork.receive('sub#0', 'message-1'));
    await unitOfWork.beginTransaction();
    expect(await receive()).toBe(true);
    expect(await receive()).toBe(false);
    await unitOfWork.rollbackTransaction();

    await unitOfWork.beginTransaction();
    expect(await receive()).toBe(true);
    await unitOfWork.commitTransaction();

    await unitOfWork.beginTransaction();
    expect(await receive()).toBe(false);
    await unitOfWork.rollbackTransaction();
  });

  it('keeps an outbox entry staged until its commit, and drops it with a rollback', async () => {
    const unitOfWork = new PostgresUnitOfWork(database);
    const fact = new (class extends Event<string> {})({ name: 'Fact', payload: 'a' });

    await unitOfWork.beginTransaction();
    await unitOfWork.within(() => unitOfWork.outbox.append([fact]));
    expect(await unitOfWork.outbox.pending()).toEqual([]);
    await unitOfWork.rollbackTransaction();
    expect(await unitOfWork.outbox.pending()).toEqual([]);

    await unitOfWork.beginTransaction();
    await unitOfWork.within(() => unitOfWork.outbox.append([fact]));
    await unitOfWork.commitTransaction();
    expect(await unitOfWork.outbox.pending()).toHaveLength(1);
  });
});

describe('PostgresDatabase', () => {
  it('keeps its tables and settings across a restart, and makes a setting once', async () => {
    const url = await createEphemeralUrl();

    const first = await PostgresDatabase.open(url);
    first.declare('things', TABLE);
    await first.migrate();
    await first.run("INSERT INTO things VALUES ('kept')");
    expect(await first.setting('key', () => 'made once')).toBe('made once');
    await first.close();

    const second = await PostgresDatabase.open(url);
    second.declare('things', TABLE);
    await second.migrate();
    expect((await second.get<{ id: string }>('SELECT id FROM things'))!.id).toBe('kept');
    expect(await second.setting('key', () => 'made again')).toBe('made once');
    await second.close();
  });

  it('lets two processes start on an empty database and make its tables once', async () => {
    const url = await createEphemeralUrl();
    const one = await PostgresDatabase.open(url);
    const two = await PostgresDatabase.open(url);
    for (const database of [one, two]) database.declare('things', TABLE);

    await Promise.all([one.migrate(), two.migrate()]);
    await one.run("INSERT INTO things VALUES ('shared')");
    expect((await two.all('SELECT id FROM things')).length).toBe(1);

    await one.close();
    await two.close();
  });

  it('keeps the outbox across processes: a fact committed by one is pending to the other', async () => {
    const url = await createEphemeralUrl();
    const writer = await PostgresDatabase.open(url);
    const reader = await PostgresDatabase.open(url);
    writer.declare('things', TABLE);
    await writer.migrate();
    reader.declare('things', TABLE);
    await reader.migrate();

    const unitOfWork = new PostgresUnitOfWork(writer);
    await unitOfWork.beginTransaction();
    await unitOfWork.within(() =>
      unitOfWork.outbox.append([new (class extends Event<string> {})({ name: 'Fact', payload: 'x' })]),
    );
    await unitOfWork.commitTransaction();

    expect(await new PostgresOutbox(reader).pending()).toHaveLength(1);
    await writer.close();
    await reader.close();
  });

  it('runs a statement beside a transaction waiting for its write lock at once, on a connection of its own (ADR 123, ADR 204)', async () => {
    // A relay deletes the outbox entry it delivered outside any write turn (PostgresOutbox). On one shared connection, had it run
    // between BEGIN and the write lock, it would have held the row in a transaction waiting for the lock, while the process holding
    // the lock waited for the row: a deadlock. With a connection per transaction it never joins one.
    const url = await createEphemeralUrl();
    const one = await PostgresDatabase.open(url);
    const two = await PostgresDatabase.open(url);
    for (const database of [one, two]) {
      database.declare('things', TABLE);
      await database.migrate();
    }
    await one.run("INSERT INTO things VALUES ('entry')");

    const holder = new PostgresUnitOfWork(two);
    await holder.beginTransaction();
    const waiter = new PostgresUnitOfWork(one);
    const waiting = waiter.beginTransaction();
    await new Promise(resolve => setImmediate(resolve));

    await expect(one.run("DELETE FROM things WHERE id = 'entry'")).resolves.toBe(1);
    await expect(holder.within(() => two.run("DELETE FROM things WHERE id = 'entry'"))).resolves.toBe(0);
    await holder.commitTransaction();
    await expect(waiting).resolves.toBeUndefined();
    await waiter.rollbackTransaction();

    await one.close();
    await two.close();
  }, 20_000);

  it('turns ? placeholders into positional ones, outside quoted text', () => {
    expect(toPositional('SELECT \'?\' AS q, ? AS a, "?" AS b, ? AS c')).toBe(
      'SELECT \'?\' AS q, $1 AS a, "?" AS b, $2 AS c',
    );
  });
});
