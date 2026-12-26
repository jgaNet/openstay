import { EventEmitter } from 'node:events';

import { CommandEvent, DomainEvent, Exception, IResult, Result } from '@Architecture/Domain';
import {
  awaitOperation,
  CommandHandler,
  CommandStore,
  EventHandler,
  ExecutionContext,
  OperationStatus,
  StoredCommand,
} from '@Architecture/Application';
import { InMemoryDataSource } from '@Architecture/Infrastructure/DataSources/InMemoryDataSource';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';

import { carriesSecret, DurableCommandBus } from './DurableCommandBus';
import { InMemoryEventBus } from './InMemoryEventBus';

class Greet extends CommandEvent<{ name: string }> {}
class SignIn extends CommandEvent<{ email: string; password: string }> {}
class Greeted extends DomainEvent<{ name: string }> {}

class Refusal extends Exception {
  constructor() {
    super({ service: 'Test', type: 'NotWelcome', message: 'Not welcome' });
  }
}

/** A store that keeps the commands in a map, and can be told to fail or to hold a store. */
class FakeStore implements CommandStore {
  readonly kept = new Map<string, StoredCommand>();
  readonly events: string[] = [];
  lapsedOnes: StoredCommand[] = [];
  failing = false;
  gate: (() => void) | null = null;
  /** Set, a command is forgotten only once the test lets it: a database slow to answer. */
  doneGate: Promise<void> | null = null;
  held = 0;

  async store(command: StoredCommand) {
    if (this.gate) await new Promise<void>(resolve => (this.gate = resolve));
    if (this.failing) throw new Error('The database is down');
    this.kept.set(command.id, command);
    this.events.push(`stored ${command.event.name}`);
  }
  async lapsed() {
    return this.lapsedOnes;
  }
  async done(id: string) {
    if (this.doneGate) await this.doneGate;
    this.kept.delete(id);
    this.events.push(`done ${id}`);
  }
  async release() {
    const given = this.held;
    this.held = 0;
    this.events.push(`released ${given}`);
    return given;
  }
}

/** Greets: one change to a store, refused for « nobody ». */
class GreetHandler extends CommandHandler<Greet> {
  runs = 0;
  constructor(
    private readonly store: FakeStore,
    private readonly greetings: InMemoryDataSource<string>,
  ) {
    super();
  }
  async execute(event: Greet): Promise<IResult<unknown>> {
    this.store.events.push(`ran ${event.payload.name}`);
    if (event.payload.name === 'nobody') return Result.fail(new Refusal());
    this.runs++;
    this.greetings.collection.set(`${this.greetings.collection.size}`, event.payload.name);
    return Result.ok({ greeted: event.payload.name });
  }
}

class SignInHandler extends CommandHandler<SignIn> {
  async execute(): Promise<IResult<unknown>> {
    return Result.ok();
  }
}

class GreetedHandler extends EventHandler<Greeted> {
  async execute(): Promise<IResult<unknown>> {
    return Result.ok();
  }
}

/** ADR 219: a command is stored before it runs, forgotten once decided, and run again, once, when its process stopped first. */
describe('DurableCommandBus', () => {
  let store: FakeStore;
  let greetings: InMemoryDataSource<string>;
  let bus: DurableCommandBus;
  let handler: GreetHandler;
  const context = (traceId = 'trace', auth: ExecutionContext['auth'] = { subjectId: 'alice' }) =>
    new ExecutionContext({
      traceId,
      auth,
      eventBus: bus,
      unitOfWork: new InMemoryUnitOfWork([greetings], new InMemoryOutbox(), inbox),
    });
  let inbox: InMemoryDataSource<true>;

  beforeEach(async () => {
    store = new FakeStore();
    greetings = new InMemoryDataSource<string>();
    inbox = new InMemoryDataSource<true>();
    bus = new DurableCommandBus(
      new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date('2026-12-23T10:00:00Z') }),
      store,
      {
        contextOf: (traceId, auth) => context(traceId, auth),
        decided: async id => id === 'decided',
        wake: async () => void store.events.push('woke the others'),
      },
    );
    handler = new GreetHandler(store, greetings);
    await bus.subscribe(Greet.name, handler);
    await bus.subscribe(SignIn.name, new SignInHandler());
    await bus.subscribe(Greeted.name, new GreetedHandler());
  });

  it('stores a command before its handler runs it, with its caller and trace, and forgets it once decided', async () => {
    const operation = bus.publish(Greet.set({ name: 'bob' }), context('trace-1'));
    expect(operation.stored).toBeDefined();
    await operation.stored;
    const kept = store.kept.get(operation.id);
    expect(kept).toMatchObject({ traceId: 'trace-1', auth: { subjectId: 'alice' }, event: { name: Greet.name } });

    await awaitOperation(operation);
    expect(operation.status).toBe(OperationStatus.SUCCESS);
    await bus.idle();
    await new Promise(resolve => setImmediate(resolve));
    expect(store.events).toEqual(['stored Greet', 'ran bob', `done ${operation.id}`]);
    expect(store.kept.size).toBe(0);
  });

  it('is idle only once every command it decided is forgotten, however slowly the store answers', async () => {
    let letGo: () => void = () => undefined;
    store.doneGate = new Promise<void>(resolve => (letGo = resolve));
    const operation = bus.publish(Greet.set({ name: 'dan' }), context());
    await awaitOperation(operation);
    let idle = false;
    const waiting = bus.idle().then(() => (idle = true));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(idle).toBe(false);
    expect(store.kept.has(operation.id)).toBe(true);
    letGo();
    await waiting;
    expect(store.kept.size).toBe(0);
  });

  it('runs nothing until the command is stored', async () => {
    store.gate = () => undefined;
    const operation = bus.publish(Greet.set({ name: 'bob' }), context());
    await new Promise(resolve => setImmediate(resolve));
    expect(store.events).toEqual([]);
    store.gate!();
    await awaitOperation(operation);
    expect(store.events.slice(0, 2)).toEqual(['stored Greet', 'ran bob']);
  });

  it('forgets a refused command as it forgets one that succeeded: a refusal is an outcome', async () => {
    const operation = bus.publish(Greet.set({ name: 'nobody' }), context());
    await awaitOperation(operation);
    expect(operation.status).toBe(OperationStatus.ERROR);
    await new Promise(resolve => setImmediate(resolve));
    expect(store.kept.size).toBe(0);
  });

  it('fails a command it could not store, and runs it nowhere', async () => {
    store.failing = true;
    const operation = bus.publish(Greet.set({ name: 'bob' }), context());
    await expect(operation.stored).rejects.toThrow('The database is down');
    await awaitOperation(operation);
    expect(operation.status).toBe(OperationStatus.ERROR);
    expect(store.events).toEqual([]);
  });

  it('stores neither a fact, nor a message relayed with its id, nor a command that carries a secret', async () => {
    expect(bus.publish(Greeted.set({ name: 'bob' }), context()).stored).toBeUndefined();
    expect(bus.publish(Greet.set({ name: 'bob' }), context(), 'relayed').stored).toBeUndefined();
    const signIn = bus.publish(SignIn.set({ email: 'a@b.c', password: 'hunter2' }), context());
    expect(signIn.stored).toBeUndefined();
    await awaitOperation(signIn);
    expect(signIn.status).toBe(OperationStatus.SUCCESS);
    expect([...store.kept.values()].map(command => command.event.name)).not.toContain(SignIn.name);
  });

  it('reads a secret by its field’s name', () => {
    for (const field of ['password', 'secret', 'token', 'code', 'recoveryCode'])
      expect(carriesSecret(Greet.set({ name: 'x', [field]: 'y' } as never))).toBe(true);
    expect(carriesSecret(Greet.set({ name: 'x', postalCode: '17540' } as never))).toBe(false);
  });

  it('runs a lapsed command again under its id, for its caller, and forgets it once decided', async () => {
    store.lapsedOnes = [
      { id: 'lost', event: Greet.set({ name: 'carol' }), traceId: 'trace-lost', auth: { subjectId: 'carol' } },
    ];
    store.kept.set('lost', store.lapsedOnes[0]);
    expect(await bus.recover()).toEqual(['lost']);
    await bus.idle();
    await new Promise(resolve => setImmediate(resolve));
    expect(store.events).toEqual(['ran carol', 'done lost']);
    expect(store.kept.size).toBe(0);
  });

  it('does not run again a lapsed command whose outcome was recorded: it only forgets it', async () => {
    store.lapsedOnes = [{ id: 'decided', event: Greet.set({ name: 'dan' }), traceId: 't', auth: {} }];
    expect(await bus.recover()).toEqual([]);
    expect(store.events).toEqual(['done decided']);
  });

  it('changes nothing when it runs again a command whose first run had committed', async () => {
    const operation = bus.publish(Greet.set({ name: 'erin' }), context());
    await awaitOperation(operation);
    expect(handler.runs).toBe(1);

    // The process stopped after the commit, before the command was forgotten: another one takes it again.
    store.lapsedOnes = [{ id: operation.id, event: Greet.set({ name: 'erin' }), traceId: 't', auth: {} }];
    await bus.recover();
    await bus.idle();
    expect(handler.runs).toBe(1);
    expect([...greetings.collection.values()]).toEqual(['erin']);
  });

  it('answers that an operation is recorded when the bus it wraps says so, so that a 202 waits for it (ADR 220)', async () => {
    let record: () => void = () => undefined;
    const inner = new InMemoryEventBus({
      eventEmitter: new EventEmitter(),
      clock: () => new Date('2026-12-23T10:00:00Z'),
    });
    const recording = Object.assign(inner, {
      recorded: (_id: string) => new Promise<void>(resolve => (record = resolve)),
    });
    const wrapping = new DurableCommandBus(recording, store, {
      contextOf: (traceId, auth) => context(traceId, auth),
      decided: async () => false,
    });
    let recorded = false;
    const waiting = wrapping.recorded('op-1').then(() => (recorded = true));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(recorded).toBe(false);
    record();
    await waiting;
    expect(recorded).toBe(true);
  });

  it('gives back, as it stops, the commands it holds and wakes the other processes to take them (ADR 221)', async () => {
    store.held = 2;
    expect(await bus.release()).toBe(2);
    expect(store.events).toEqual(['released 2', 'woke the others']);
  });

  it('wakes nobody when it holds no command as it stops', async () => {
    expect(await bus.release()).toBe(0);
    expect(store.events).toEqual(['released 0']);
  });
});
