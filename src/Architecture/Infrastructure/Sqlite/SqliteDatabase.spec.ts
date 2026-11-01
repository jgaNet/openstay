import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Event } from '@Architecture/Domain';

import { SqliteDatabase } from './SqliteDatabase';
import { SqliteOutbox } from './SqliteOutbox';
import { SqliteUnitOfWork } from './SqliteUnitOfWork';

const TABLE = 'CREATE TABLE IF NOT EXISTS things (id TEXT PRIMARY KEY)';

describe('SqliteUnitOfWork', () => {
  let database: SqliteDatabase;
  beforeEach(() => {
    database = new SqliteDatabase(':memory:');
    database.connection.exec(TABLE);
  });
  afterEach(() => database.close());

  const count = () => (database.connection.prepare('SELECT COUNT(*) AS n FROM things').get() as { n: number }).n;

  it('keeps what a commit made and nothing a rollback undid', async () => {
    const committed = new SqliteUnitOfWork(database);
    await committed.beginTransaction();
    database.connection.exec("INSERT INTO things VALUES ('kept')");
    await committed.commitTransaction();

    const rolledBack = new SqliteUnitOfWork(database);
    await rolledBack.beginTransaction();
    database.connection.exec("INSERT INTO things VALUES ('undone')");
    await rolledBack.rollbackTransaction();

    expect(count()).toBe(1);
  });

  it('gives one transaction at a time: a second waits for the first to end', async () => {
    const first = new SqliteUnitOfWork(database);
    const second = new SqliteUnitOfWork(database);
    await first.beginTransaction();

    let secondBegan = false;
    const pending = second.beginTransaction().then(() => (secondBegan = true));
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(secondBegan).toBe(false);

    await first.rollbackTransaction();
    await pending;
    expect(secondBegan).toBe(true);
    await second.rollbackTransaction();
  });

  it('publishes an outbox entry only once its transaction has committed', async () => {
    const outbox = new SqliteOutbox(database);
    const unitOfWork = new SqliteUnitOfWork(database);

    await unitOfWork.beginTransaction();
    outbox.append([new Event({ name: 'Something', payload: { n: 1 } })]);
    expect(outbox.pending()).toEqual([]);
    await unitOfWork.commitTransaction();

    expect(outbox.pending().map(entry => [entry.event.name, entry.event.payload])).toEqual([['Something', { n: 1 }]]);
  });

  it('drops the outbox entries of a rolled-back transaction with its writes', async () => {
    const outbox = new SqliteOutbox(database);
    const unitOfWork = new SqliteUnitOfWork(database);

    await unitOfWork.beginTransaction();
    outbox.append([new Event({ name: 'Never', payload: {} })]);
    await unitOfWork.rollbackTransaction();

    expect(outbox.pending()).toEqual([]);
  });
});

describe('a file database', () => {
  it('keeps its settings and its outbox across a reopen', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sqlite-spec-'));
    const path = join(directory, 'state.sqlite');
    try {
      const first = new SqliteDatabase(path);
      const key = first.setting('key', () => 'made-once');
      first.connection.exec("INSERT INTO outbox (id, status, name, payload) VALUES ('e', 'pending', 'Kept', '{}')");
      first.close();

      const second = new SqliteDatabase(path);
      expect(second.setting('key', () => 'made-again')).toBe(key);
      expect(new SqliteOutbox(second).pending().map(entry => entry.event.name)).toEqual(['Kept']);
      second.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
