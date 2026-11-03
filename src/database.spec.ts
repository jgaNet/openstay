import { Database, isUniqueViolation, openDatabase } from './database';
import { testDatabaseUrl } from './testing/test-database';

function insertAccount(id: string, email: string): string {
  return `INSERT INTO accounts (id, email, password_hash, roles, created_at)
    VALUES ('${id}', '${email}', 'hash', '[]', '2026-01-01T00:00:00.000Z')`;
}

async function accountCount(db: Database): Promise<number> {
  return (await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM accounts'))!.count;
}

describe('the database', () => {
  it('prepares an empty database, and keeps its rows when it is opened again', async () => {
    const url = await testDatabaseUrl();
    const db = await openDatabase(url);
    await db.run(insertAccount('host', 'Host@Example.com'));
    await db.close();

    const again = await openDatabase(url);
    expect(await again.get("SELECT email FROM accounts WHERE id = 'host'")).toEqual({ email: 'Host@Example.com' });
    await again.close();
  });

  it('answers a count as a number, and how many rows a write changed', async () => {
    const db = await openDatabase(await testDatabaseUrl());
    expect(await accountCount(db)).toBe(0);
    expect(await db.run(insertAccount('a', 'a@example.com'))).toBe(1);
    expect(await db.run(insertAccount('b', 'b@example.com'))).toBe(1);
    expect(await db.run("UPDATE accounts SET roles = '[\"host\"]' WHERE id = 'a'")).toBe(1);
    expect(await db.run("DELETE FROM accounts WHERE id = 'missing'")).toBe(0);
    expect(await accountCount(db)).toBe(2);
    await db.close();
  });

  it('keeps every write of a transaction that completes, and none of one that throws', async () => {
    const db = await openDatabase(await testDatabaseUrl());
    await db.transaction(async () => {
      await db.run(insertAccount('a', 'a@example.com'));
      await db.run(insertAccount('b', 'b@example.com'));
    });
    await expect(
      db.transaction(async () => {
        await db.run(insertAccount('c', 'c@example.com'));
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await accountCount(db)).toBe(2);
    await db.close();
  });

  it('joins a transaction already open: when the outer one throws, so does the write of the inner one', async () => {
    const db = await openDatabase(await testDatabaseUrl());
    await expect(
      db.transaction(async () => {
        await db.transaction(async () => {
          await db.run(insertAccount('inner', 'inner@example.com'));
        });
        await db.run(insertAccount('outer', 'outer@example.com'));
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await accountCount(db)).toBe(0);
    await db.close();
  });

  it('runs one transaction at a time across connections, so each sees what the other has committed', async () => {
    const url = await testDatabaseUrl();
    const first = await openDatabase(url);
    const second = await openDatabase(url);
    // Each transaction checks the table is empty, waits, then writes: without the write lock both would write.
    const claim = (db: Database, id: string) =>
      db.transaction(async () => {
        const seen = await db.get<{ count: number }>('SELECT COUNT(*) AS count FROM webhook_events');
        await new Promise(resolve => setTimeout(resolve, 50));
        if (seen!.count === 0) {
          await db.run("INSERT INTO webhook_events (id, type, received_at) VALUES ($1, 'test', '2026-01-01')", [id]);
        }
      });
    await Promise.all([claim(first, 'one'), claim(second, 'two')]);
    expect((await first.get<{ count: number }>('SELECT COUNT(*) AS count FROM webhook_events'))!.count).toBe(1);
    await first.close();
    await second.close();
  });

  it('tells a unique violation from any other error', async () => {
    const db = await openDatabase(await testDatabaseUrl());
    await db.run(insertAccount('a', 'a@example.com'));
    const duplicate = await db.run(insertAccount('a', 'other@example.com')).catch((error: unknown) => error);
    expect(isUniqueViolation(duplicate)).toBe(true);
    const other = await db.run('SELECT nothing FROM nowhere').catch((error: unknown) => error);
    expect(isUniqueViolation(other)).toBe(false);
    expect(isUniqueViolation('UNIQUE constraint failed')).toBe(false);
    await db.close();
  });

  it('keeps an email unique whatever its case', async () => {
    const db = await openDatabase(await testDatabaseUrl());
    await db.run(insertAccount('a', 'Host@Example.com'));
    const duplicate = await db.run(insertAccount('b', 'host@example.COM')).catch((error: unknown) => error);
    expect(isUniqueViolation(duplicate)).toBe(true);
    await db.close();
  });
});
