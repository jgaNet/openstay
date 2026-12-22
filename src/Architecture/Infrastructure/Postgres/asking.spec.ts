import { EventEmitter } from 'events';

import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { CommandEvent, IResult, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { PostgresDatabase } from './PostgresDatabase';
import { PostgresUnitOfWork } from './PostgresUnitOfWork';
import { openEphemeralDatabase } from './ephemeral';

const TABLE = 'CREATE TABLE IF NOT EXISTS things (id TEXT PRIMARY KEY)';

class Keep extends CommandEvent<{ id: string }> {}

/**
 * A command that asks a slow system (a channel manager, a geocoder, an address someone else serves) before it writes (ADR 205). It
 * asks before its transaction opens, so the write lock is not held while it waits: an independent write of another request commits
 * meanwhile, at once (finding F08 of the production hardening audit, ADR 198, outside the payments).
 */
describe('Asking another system outside the transaction, on PostgreSQL (ADR 205)', () => {
  let database: PostgresDatabase;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    database.declare('things', TABLE);
    await database.migrate();
  });
  afterEach(() => database.close());

  class SlowlyAskingHandler extends CommandHandler<Keep> {
    answered!: () => void;
    started!: () => void;
    /** Resolves once the other system was asked, and waits for its answer. */
    readonly asked = new Promise<void>(resolve => (this.started = resolve));

    protected override async ask(): Promise<IResult<string>> {
      this.started();
      await new Promise<void>(resolve => (this.answered = resolve));
      return Result.ok('answer');
    }

    async execute(event: Keep, context: ExecutionContext): Promise<IResult<unknown>> {
      const answer = await this.answerOf<string>(event, context);
      if (answer.isFailure()) return answer;
      await database.run('INSERT INTO things VALUES (?)', `${event.payload.id}:${answer.data}`);
      return Result.ok();
    }
  }

  it('lets an independent write commit at once while a command waits on the other system, then writes in its own transaction', async () => {
    const handler = new SlowlyAskingHandler();
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'host-1', role: 'user' },
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });
    const running = handler.handle(bus.publish(Keep.set({ id: 'slow' }), context));
    await handler.asked;

    const started = performance.now();
    const other = new PostgresUnitOfWork(database);
    await other.beginTransaction();
    await other.within(() => database.run("INSERT INTO things VALUES ('independent')"));
    await other.commitTransaction();
    expect(performance.now() - started).toBeLessThan(200);

    handler.answered();
    expect((await running).status).toBe('SUCCESS');
    const ids = (await database.all<{ id: string }>('SELECT id FROM things ORDER BY id')).map(row => row.id);
    expect(ids).toEqual(['independent', 'slow:answer']);
  });
});
