/**
 * How write transactions keep out of each other's way (ADR 216): under the global lock, one at a time; with locks on resources,
 * side by side, the ones that lock the same resource one after the other, and a race lost to another transaction answered as the
 * conflict it is.
 */
import { ConcurrencyConflictException } from '@Architecture/Domain';

import { PostgresDatabase, WriteLocks } from './PostgresDatabase';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';
import { createEphemeralUrl } from './ephemeral';

const TABLE = 'CREATE TABLE IF NOT EXISTS counters (id TEXT PRIMARY KEY, value INTEGER NOT NULL)';

async function open(writeLocks: WriteLocks): Promise<PostgresDatabase> {
  const database = await PostgresDatabase.open(await createEphemeralUrl(), { writeLocks });
  database.declare('things', TABLE);
  await database.migrate();
  return database;
}

/** Runs `work` in a transaction of its own, and commits it; rolls it back, and throws again, when it throws. */
async function inTransaction<T>(database: PostgresDatabase, work: () => Promise<T>): Promise<T> {
  const unitOfWork = new PostgresUnitOfWork(database);
  await unitOfWork.beginTransaction();
  try {
    const result = await unitOfWork.within(work);
    await unitOfWork.commitTransaction();
    return result;
  } catch (error) {
    await unitOfWork.rollbackTransaction();
    throw error;
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('Write locks (ADR 216)', () => {
  const opened: PostgresDatabase[] = [];
  afterAll(async () => Promise.all(opened.map(each => each.close())));

  async function database(writeLocks: WriteLocks) {
    const each = await open(writeLocks);
    opened.push(each);
    return each;
  }

  it('runs two transactions on different resources side by side with locks on resources, one after the other under the global lock', async () => {
    const overlap = async (writeLocks: WriteLocks) => {
      const db = await database(writeLocks);
      let inside = 0;
      let most = 0;
      const work = (resource: string) =>
        inTransaction(db, async () => {
          await db.lock(resource);
          inside++;
          most = Math.max(most, inside);
          await pause(100);
          inside--;
        });
      await Promise.all([work('calendar:a'), work('calendar:b')]);
      return most;
    };

    expect(await overlap('resources')).toBe(2);
    expect(await overlap('global')).toBe(1);
  });

  it('lets one transaction at a time hold a resource: the second reads what the first committed', async () => {
    const db = await database('resources');
    await db.run("INSERT INTO counters VALUES ('c', 0)");
    const increment = () =>
      inTransaction(db, async () => {
        await db.lock('counter:c');
        const { value } = (await db.get<{ value: number }>("SELECT value FROM counters WHERE id = 'c'"))!;
        await pause(50);
        await db.run("UPDATE counters SET value = ? WHERE id = 'c'", value + 1);
      });

    await Promise.all([increment(), increment(), increment(), increment()]);

    expect((await db.get<{ value: number }>("SELECT value FROM counters WHERE id = 'c'"))!.value).toBe(4);
  });

  it('answers a deadlock between two transactions as a conflict, and lets the other one commit', async () => {
    const db = await database('resources');
    await db.run("INSERT INTO counters VALUES ('a', 0), ('b', 0)");
    const crossing = (first: string, second: string) =>
      inTransaction(db, async () => {
        await db.run('UPDATE counters SET value = value + 1 WHERE id = ?', first);
        await pause(100);
        await db.run('UPDATE counters SET value = value + 1 WHERE id = ?', second);
      });

    const outcomes = await Promise.allSettled([crossing('a', 'b'), crossing('b', 'a')]);

    const lost = outcomes.filter(each => each.status === 'rejected') as PromiseRejectedResult[];
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toBeInstanceOf(ConcurrencyConflictException);
    expect((await db.all<{ value: number }>('SELECT value FROM counters ORDER BY id')).map(row => row.value)).toEqual([
      1, 1,
    ]);
  });

  it('answers a unique key another transaction wrote first as a conflict, its code kept for the adapter that knows it', async () => {
    const db = await database('resources');
    const insert = () =>
      inTransaction(db, async () => {
        await db.get("SELECT id FROM counters WHERE id = 'once'");
        await pause(50);
        await db.run("INSERT INTO counters VALUES ('once', 1)");
      });

    const outcomes = await Promise.allSettled([insert(), insert()]);

    const lost = outcomes.filter(each => each.status === 'rejected') as PromiseRejectedResult[];
    expect(lost).toHaveLength(1);
    expect(lost[0].reason).toBeInstanceOf(ConcurrencyConflictException);
    expect((lost[0].reason as { code: string }).code).toBe('23505');
  });

  it('takes no lock outside a transaction', async () => {
    const db = await database('resources');
    await expect(db.lock('calendar:a')).resolves.toBeUndefined();
  });
});
