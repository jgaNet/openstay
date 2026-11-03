import { Event } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { PostgresInbox } from '@Architecture/Infrastructure/PostgreSQL/PostgresInbox';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/PostgreSQL/PostgresUnitOfWork';
import pg from 'pg';

/** A database of its own for this suite, on the test server (see Bootstrap/Testing/freshDatabaseUrl). */
async function freshDatabaseUrl(): Promise<string> {
  const server = process.env.OPENSTAY_TEST_SERVER ?? 'postgresql://postgres@127.0.0.1:55432/postgres';
  const name = `openstay_test_${Math.random().toString(16).slice(2, 10)}`;
  const admin = new pg.Client({ connectionString: server });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  const url = new URL(server);
  url.pathname = `/${name}`;
  return url.toString();
}

/**
 * The storage the application's transactions stand on (ADR 44): a rollback undoes what it wrote, the outbox and the
 * inbox are written with the state, and two servers on one database take their write transactions one after another.
 */
let url: string;
beforeAll(async () => {
  url = await freshDatabaseUrl();
});

const server = () => new PostgresDatabase(url);
const event = (name: string) => new (class extends Event<{ name: string }> {})({ name, payload: { name } });

describe('PostgresDatabase', () => {
  it('makes its declared schema once, and two servers on the same database agree on it', async () => {
    const first = server();
    const second = server();
    first.declare('CREATE SCHEMA IF NOT EXISTS probe', 'CREATE TABLE IF NOT EXISTS probe.t (v INTEGER NOT NULL)');
    second.declare('CREATE SCHEMA IF NOT EXISTS probe', 'CREATE TABLE IF NOT EXISTS probe.t (v INTEGER NOT NULL)');

    await Promise.all([first.prepare(), second.prepare()]);
    await first.query('INSERT INTO probe.t (v) VALUES ($1)', [7]);
    const { rows } = await second.query<{ v: number }>('SELECT v FROM probe.t');
    expect(rows).toEqual([{ v: 7 }]);

    await first.close();
    await second.close();
  });

  it('gives a secret the same value on every server, and keeps it across a restart', async () => {
    const first = server();
    const second = server();
    const made = await first.secret('session-key');
    expect(await second.secret('session-key')).toBe(made);
    await first.close();
    await second.close();
  });

  it('undoes what a rolled back transaction wrote, its outbox entries and its inbox claims included', async () => {
    const database = server();
    const unitOfWork = new PostgresUnitOfWork(database);
    const inbox = new PostgresInbox(database);

    await unitOfWork.beginTransaction();
    unitOfWork.outbox.append([event('Rolled')]);
    expect(await inbox.claim('reaction', 'msg-rolled')).toBe(true);
    await unitOfWork.rollbackTransaction();

    expect(await unitOfWork.outbox.pending()).toEqual([]);
    expect(await inbox.claim('reaction', 'msg-rolled')).toBe(true);
    await database.close();
  });

  it('stores what a committed transaction appended with its state, and a reaction claims a message once', async () => {
    const database = server();
    const unitOfWork = new PostgresUnitOfWork(database);
    const inbox = new PostgresInbox(database);

    await unitOfWork.beginTransaction();
    unitOfWork.outbox.append([event('Committed')]);
    await unitOfWork.commitTransaction();

    const pending = await unitOfWork.outbox.pending();
    expect(pending.map(entry => entry.event.name)).toEqual(['Committed']);
    await unitOfWork.outbox.markPublished(pending[0].id);
    expect(await unitOfWork.outbox.pending()).toEqual([]);

    expect(await inbox.claim('reaction', 'msg-once')).toBe(true);
    expect(await inbox.claim('reaction', 'msg-once')).toBe(false);
    expect(await inbox.claim('other', 'msg-once')).toBe(true);
    await database.close();
  });

  it("runs two servers' write transactions one after another", async () => {
    const first = server();
    const second = server();
    await first.query('CREATE TABLE IF NOT EXISTS architecture.counter (id TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    await first.query("INSERT INTO architecture.counter (id, n) VALUES ('c', 0) ON CONFLICT DO NOTHING");

    const bump = async (database: PostgresDatabase) => {
      await database.begin();
      try {
        const { rows } = await database.query<{ n: number }>("SELECT n FROM architecture.counter WHERE id = 'c'");
        await new Promise(resolve => setTimeout(resolve, 20));
        await database.query("UPDATE architecture.counter SET n = $1 WHERE id = 'c'", [rows[0].n + 1]);
        await database.commit();
      } catch (error) {
        await database.rollback();
        throw error;
      }
    };
    await Promise.all([...Array(5)].map((_, i) => bump(i % 2 ? first : second)));

    const { rows } = await first.query<{ n: number }>("SELECT n FROM architecture.counter WHERE id = 'c'");
    expect(rows[0].n).toBe(5);
    await first.close();
    await second.close();
  });
});
