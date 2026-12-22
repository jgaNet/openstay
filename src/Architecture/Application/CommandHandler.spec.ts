import { EventEmitter } from 'events';
import { expect, jest } from '@jest/globals';

import {
  AggregateRoot,
  CommandEvent,
  ConcurrencyConflictException,
  DomainEvent,
  IResult,
  NotAllowedException,
  Result,
} from '@Architecture/Domain';
import { Id } from '@Architecture/Domain';
import { CommandHandler } from './CommandHandler';
import { EventBus } from './EventBus';
import { ExecutionContext, UnitOfWork } from './ExecutionContext';
import { OperationStatus } from './Operation';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';

class Greet extends CommandEvent<{ name: string; then?: 'fail' | 'throw'; conflicts?: number }> {}
class Greeted extends DomainEvent<{ name: string }> {}

class Greeter extends AggregateRoot {
  greet(name: string) {
    this.record(Greeted.set({ name }));
  }
}

/** The shape of every concrete handler: a guard for who may call, an execute for the use case. Roles are strings to the mechanics. */
class GreetHandler extends CommandHandler<Greet> {
  /** How many times `execute()` ran: a conflict re-runs it from a fresh read (ADR 25). */
  executions = 0;

  protected async guard(_: Greet, { auth }: ExecutionContext): Promise<IResult<unknown>> {
    return auth.role === 'guest' ? Result.fail(new NotAllowedException('Test', 'Guests cannot greet')) : Result.ok();
  }

  async execute({ payload }: Greet, context: ExecutionContext): Promise<IResult<string>> {
    this.executions++;
    if (payload.then === 'throw') throw new Error('boom');
    if (payload.then === 'fail') return Result.fail(new NotAllowedException('Test', 'Refused'));
    if (payload.conflicts && this.executions <= payload.conflicts) {
      return Result.fail(new ConcurrencyConflictException('Test', 'The greeter changed since it was read'));
    }

    const greeter = new Greeter(new Id('greeter'));
    greeter.greet(payload.name);
    this.publishDomainEvents(greeter, context);

    return Result.ok(`Hello ${payload.name}`);
  }
}

/** Records the order of things, so the tests can see what happened before what. */
class RecordingUnitOfWork implements UnitOfWork {
  async receive(): Promise<boolean> {
    return true;
  }

  log: string[] = [];
  outbox = new InMemoryOutbox();
  #active = false;

  async beginTransaction() {
    this.#active = true;
    this.log.push('begin');
  }
  async commitTransaction() {
    this.#active = false;
    this.log.push('commit');
  }
  async rollbackTransaction() {
    this.#active = false;
    this.log.push('rollback');
  }
  hasActiveTransaction() {
    return this.#active;
  }
  another(): UnitOfWork {
    return new RecordingUnitOfWork();
  }
}

describe('CommandHandler.handle()', () => {
  let unitOfWork: RecordingUnitOfWork;
  let eventBus: EventBus;
  let publish: ReturnType<typeof jest.fn>;

  beforeEach(() => {
    unitOfWork = new RecordingUnitOfWork();
    publish = jest.fn(() => {
      unitOfWork.log.push('publish');
      return { settled: Promise.resolve() };
    });
    eventBus = { connect: jest.fn(), publish, subscribe: jest.fn() } as unknown as EventBus;
  });

  // The bus hands the handler an Operation; the in-memory bus builds one for us.
  const operationFor = (payload: Greet['payload'], role = 'user') => {
    const context = new ExecutionContext({
      traceId: 'trace',
      eventBus,
      unitOfWork,
      auth: { subjectId: 'alice', role },
    });
    return new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }).publish(
      Greet.set(payload),
      context,
    );
  };

  it('runs the use case inside a transaction and publishes the domain events after the commit', async () => {
    const done = await new GreetHandler().handle(operationFor({ name: 'Alice' }));

    expect(done.status).toBe(OperationStatus.SUCCESS);
    expect(done.result?.data).toBe('Hello Alice');
    expect(unitOfWork.log).toEqual(['begin', 'commit', 'publish']);
    expect(publish).toHaveBeenCalledWith(
      Greeted.set({ name: 'Alice' }),
      expect.any(ExecutionContext),
      expect.any(String),
    );
    expect(await unitOfWork.outbox.pending()).toEqual([]);
  });

  it('runs the use case again from a fresh read when it lost a race, and answers with the second run', async () => {
    const handler = new GreetHandler();
    const done = await handler.handle(operationFor({ name: 'Alice', conflicts: 1 }));

    expect(done.status).toBe(OperationStatus.SUCCESS);
    expect(handler.executions).toBe(2);
    // The first attempt rolled back and published nothing; the second committed and published.
    expect(unitOfWork.log).toEqual(['begin', 'rollback', 'begin', 'commit', 'publish']);
  });

  it('refuses with the conflict after the third attempt, and publishes nothing', async () => {
    const handler = new GreetHandler();
    const done = await handler.handle(operationFor({ name: 'Alice', conflicts: 10 }));

    expect(done.status).toBe(OperationStatus.ERROR);
    expect(done.result?.error?.type).toBe('ConcurrencyConflict');
    expect(handler.executions).toBe(CommandHandler.CONFLICT_ATTEMPTS);
    expect(unitOfWork.log).toEqual(['begin', 'rollback', 'begin', 'rollback', 'begin', 'rollback']);
    expect(publish).not.toHaveBeenCalled();
  });

  it('refuses at the guard without opening a transaction or running the use case', async () => {
    const done = await new GreetHandler().handle(operationFor({ name: 'Alice' }, 'guest'));

    expect(done.status).toBe(OperationStatus.ERROR);
    expect(done.result?.error?.type).toBe('NotAllowed');
    expect(unitOfWork.log).toEqual([]);
  });

  it('rolls back a failed result and publishes nothing', async () => {
    const done = await new GreetHandler().handle(operationFor({ name: 'Alice', then: 'fail' }));

    expect(done.status).toBe(OperationStatus.ERROR);
    expect(unitOfWork.log).toEqual(['begin', 'rollback']);
    expect(publish).not.toHaveBeenCalled();
  });

  it('turns a throw into a failed operation instead of crashing, and rolls back', async () => {
    const done = await new GreetHandler().handle(operationFor({ name: 'Alice', then: 'throw' }));

    expect(done.status).toBe(OperationStatus.ERROR);
    expect(done.result?.error?.message).toBe('boom');
    expect(unitOfWork.log).toEqual(['begin', 'rollback']);
    expect(publish).not.toHaveBeenCalled();
  });
});

/**
 * A command that runs once under its key (ADR 203): the run is recorded in the inbox with the command's writes, so a second run
 * under the same key finds it and changes nothing; a failed run records nothing.
 */
describe('CommandHandler.runKey()', () => {
  class KeyedGreetHandler extends GreetHandler {
    protected override runKey({ payload }: Greet): string | null {
      return `key-${payload.name}`;
    }
  }
  /** An inbox that holds what committed transactions received, and forgets what a rolled-back one did. */
  class InboxUnitOfWork extends RecordingUnitOfWork {
    committed = new Set<string>();
    #pending = new Set<string>();
    override async receive(subscriber?: string, messageId?: string): Promise<boolean> {
      const key = `${subscriber}/${messageId}`;
      if (this.committed.has(key) || this.#pending.has(key)) return false;
      this.#pending.add(key);
      return true;
    }
    override async commitTransaction() {
      this.#pending.forEach(key => this.committed.add(key));
      this.#pending.clear();
      await super.commitTransaction();
    }
    override async rollbackTransaction() {
      this.#pending.clear();
      await super.rollbackTransaction();
    }
  }
  const run = (handler: CommandHandler<Greet>, unitOfWork: UnitOfWork, payload: Greet['payload']) => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    const context = new ExecutionContext({ traceId: 'trace', auth: { role: 'user' }, eventBus: bus, unitOfWork });
    return handler.handle(bus.publish(Greet.set(payload), context));
  };

  it('runs once under its key: a second run changes nothing and succeeds with no answer', async () => {
    const handler = new KeyedGreetHandler();
    const unitOfWork = new InboxUnitOfWork();

    const first = await run(handler, unitOfWork, { name: 'Ada' });
    const second = await run(handler, unitOfWork, { name: 'Ada' });

    expect(first.status).toBe(OperationStatus.SUCCESS);
    expect(first.result?.data).toBe('Hello Ada');
    expect(second.status).toBe(OperationStatus.SUCCESS);
    expect(second.result?.data).toBeUndefined();
    expect(handler.executions).toBe(1);
    expect(unitOfWork.committed).toEqual(new Set(['ran:Greet/key-Ada']));
  });

  it('records nothing for a run that fails, so the key may run again', async () => {
    const handler = new KeyedGreetHandler();
    const unitOfWork = new InboxUnitOfWork();

    expect((await run(handler, unitOfWork, { name: 'Bo', then: 'fail' })).status).toBe(OperationStatus.ERROR);
    expect(unitOfWork.committed.size).toBe(0);
    expect((await run(handler, unitOfWork, { name: 'Bo' })).result?.data).toBe('Hello Bo');
  });

  it('records the key again on a conflict’s retry, once the attempt that lost rolled back', async () => {
    const handler = new KeyedGreetHandler();
    const unitOfWork = new InboxUnitOfWork();

    const done = await run(handler, unitOfWork, { name: 'Cy', conflicts: 1 });

    expect(done.result?.data).toBe('Hello Cy');
    expect(handler.executions).toBe(2);
    expect(unitOfWork.committed).toEqual(new Set(['ran:Greet/key-Cy']));
  });

  it('records nothing, and runs every time, without a key', async () => {
    const handler = new GreetHandler();
    const unitOfWork = new InboxUnitOfWork();

    await run(handler, unitOfWork, { name: 'Di' });
    await run(handler, unitOfWork, { name: 'Di' });

    expect(handler.executions).toBe(2);
    expect(unitOfWork.committed.size).toBe(0);
  });
});

describe('CommandHandler.ask() (ADR 205)', () => {
  /** Asks another system for a word before its transaction: the unit of work's log shows when it asked. */
  class AskingHandler extends GreetHandler {
    constructor(
      private readonly log: string[],
      private readonly answer: () => Promise<IResult<string>>,
    ) {
      super();
    }
    protected override async ask(): Promise<IResult<string>> {
      this.log.push('ask');
      return this.answer();
    }
    override async execute(event: Greet, context: ExecutionContext): Promise<IResult<string>> {
      const word = await this.answerOf<string>(event, context);
      if (word.isFailure()) return word;
      const greeted = await super.execute(event, context);
      return greeted.isSuccess() ? Result.ok(`${word.data} ${event.payload.name}`) : greeted;
    }
  }
  const run = (handler: CommandHandler<Greet>, unitOfWork: UnitOfWork, payload: Greet['payload'], role = 'user') => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    const context = new ExecutionContext({ traceId: 'trace', auth: { role }, eventBus: bus, unitOfWork });
    return handler.handle(bus.publish(Greet.set(payload), context));
  };

  it('asks before the transaction opens, never inside it, and hands the answer to the use case', async () => {
    const unitOfWork = new RecordingUnitOfWork();
    const handler = new AskingHandler(unitOfWork.log, async () => {
      expect(unitOfWork.hasActiveTransaction()).toBe(false);
      return Result.ok('Bonjour');
    });

    const operation = await run(handler, unitOfWork, { name: 'Ada' });

    expect(operation.status).toBe(OperationStatus.SUCCESS);
    expect(operation.result).toEqual(expect.objectContaining({ data: 'Bonjour Ada' }));
    expect(unitOfWork.log.slice(0, 2)).toEqual(['ask', 'begin']);
  });

  it('asks once, and the use case re-decided after a conflict reads the same answer', async () => {
    const unitOfWork = new RecordingUnitOfWork();
    const handler = new AskingHandler(unitOfWork.log, async () => Result.ok('Bonjour'));

    const operation = await run(handler, unitOfWork, { name: 'Ada', conflicts: 1 });

    expect(operation.result).toEqual(expect.objectContaining({ data: 'Bonjour Ada' }));
    expect(unitOfWork.log.filter(step => step === 'ask')).toHaveLength(1);
    expect(unitOfWork.log.filter(step => step === 'begin')).toHaveLength(2);
  });

  it('refuses with what the other system refused, and with a failed operation when asking threw', async () => {
    const refusing = new RecordingUnitOfWork();
    const refused = await run(
      new AskingHandler(refusing.log, async () => Result.fail(new NotAllowedException('Test', 'Unreachable'))),
      refusing,
      { name: 'Ada' },
    );
    expect(refused.status).toBe(OperationStatus.ERROR);
    expect(refusing.log).toEqual(['ask', 'begin', 'rollback']);

    const throwing = new RecordingUnitOfWork();
    const thrown = await run(
      new AskingHandler(throwing.log, async () => {
        throw new Error('boom');
      }),
      throwing,
      { name: 'Ada' },
    );
    expect(thrown.status).toBe(OperationStatus.ERROR);
  });

  it('asks nothing for a caller the guard refuses', async () => {
    const unitOfWork = new RecordingUnitOfWork();
    await run(
      new AskingHandler(unitOfWork.log, async () => Result.ok('Bonjour')),
      unitOfWork,
      { name: 'Ada' },
      'guest',
    );
    expect(unitOfWork.log).toEqual([]);
  });

  it('asks when the use case is run on its own, as a test runs it', async () => {
    const unitOfWork = new RecordingUnitOfWork();
    const handler = new AskingHandler(unitOfWork.log, async () => Result.ok('Bonjour'));
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: { role: 'user' },
      eventBus: { publish: jest.fn(() => ({ settled: Promise.resolve() })) } as unknown as EventBus,
    });

    const result = await handler.execute(Greet.set({ name: 'Ada' }), context);
    expect(result.isSuccess() && result.data).toBe('Bonjour Ada');
  });
});
