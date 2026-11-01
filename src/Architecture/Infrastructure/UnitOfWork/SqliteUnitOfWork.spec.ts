import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DomainEvent, Result } from '@Architecture/Domain';
import { EventBus, ExecutionContext } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteOutbox } from '@Architecture/Infrastructure/Outbox/SqliteOutbox';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

class Noted extends DomainEvent<{ text: string }> {}

describe('SqliteUnitOfWork', () => {
  let path: string;
  let source: SqliteDataSource;
  const published: string[] = [];
  const eventBus = {
    connect: async () => undefined,
    publish: (event: DomainEvent<unknown>) => published.push(event.name),
    subscribe: async () => undefined,
  } as unknown as EventBus;

  const contextOn = (data: SqliteDataSource) =>
    new ExecutionContext({ traceId: 't', auth: {}, eventBus, unitOfWork: new SqliteUnitOfWork(data) });
  const notes = (data: SqliteDataSource) =>
    (data.database.prepare('SELECT text FROM notes').all() as { text: string }[]).map(row => row.text);
  const note = (data: SqliteDataSource, text: string) =>
    SqliteUnitOfWork.write(data, database => database.prepare('INSERT INTO notes (text) VALUES (?)').run(text));

  beforeEach(() => {
    published.length = 0;
    path = join(mkdtempSync(join(tmpdir(), 'uow-')), 'app.db');
    source = SqliteDataSource.open(path);
    source.database.exec('CREATE TABLE notes (text TEXT)');
  });
  afterEach(() => source.close());

  it('stores the writes and the facts of a transaction together at commit, then relays the facts', async () => {
    const context = contextOn(source);
    await context.withTransaction(async () => {
      note(source, 'hello');
      expect(notes(source)).toEqual([]);
      context.beforeCommit(() => context.unitOfWork!.outbox.append([Noted.set({ text: 'hello' })]));
      return Result.ok(true);
    });

    expect(notes(source)).toEqual(['hello']);
    expect(published).toEqual(['Noted']);
    expect(new SqliteOutbox(source).pending()).toEqual([]);
  });

  it('stores nothing of a transaction that fails', async () => {
    const context = contextOn(source);
    await context.withTransaction(async () => {
      note(source, 'hello');
      context.beforeCommit(() => context.unitOfWork!.outbox.append([Noted.set({ text: 'hello' })]));
      return Result.fail(new Error('refused'));
    });

    expect(notes(source)).toEqual([]);
    expect(new SqliteOutbox(source).pending()).toEqual([]);
  });

  it('keeps a fact nobody published across a reopening of the file, rebuilt by name and payload', () => {
    new SqliteOutbox(source).append([Noted.set({ text: 'kept' })]);
    source.close();
    source = SqliteDataSource.open(path);

    const [entry] = new SqliteOutbox(source).pending();
    expect(entry.event.name).toBe('Noted');
    expect(entry.event.payload).toEqual({ text: 'kept' });
  });
});
