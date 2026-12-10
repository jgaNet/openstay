import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { DomainEvent, NotFoundException, Result } from '@Architecture/Domain';
import { EventHandler, ExecutionContext, relayOutbox } from '@Architecture/Application';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryEventBus } from './InMemoryEventBus';

class Stored extends DomainEvent<{ n: number }> {}

/** A reaction that runs until the test lets it finish, and counts how many times it was handed the fact. */
class Gated extends EventHandler<Stored> {
  handled = 0;
  private release!: () => void;
  private gate = new Promise<void>(resolve => (this.release = resolve));

  failing = false;

  async execute() {
    this.handled++;
    await this.gate;
    return this.failing ? Result.fail(new NotFoundException('Test', 'the service refused')) : Result.ok();
  }

  finish() {
    this.release();
  }
}

const settle = () => new Promise(resolve => setImmediate(resolve));

/**
 * ADR 11 and ADR 13: the outbox keeps a fact until its reaction has finished. The relay used to delete the entry as soon as the bus had
 * taken the message, while the reaction had not yet begun its transaction, so a crash in between lost the fact.
 */
describe('relayOutbox', () => {
  let outbox: InMemoryOutbox;
  let bus: InMemoryEventBus;
  let reaction: Gated;
  let context: ExecutionContext;

  beforeEach(async () => {
    outbox = new InMemoryOutbox();
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    reaction = new Gated();
    await bus.subscribe(Stored.name, reaction);
    context = new ExecutionContext({ traceId: 'relay', auth: {}, eventBus: bus });
  });

  it('keeps the fact pending while its reaction runs, and marks it published once the reaction has finished', async () => {
    await outbox.append([Stored.set({ n: 1 })]);

    const relay = relayOutbox(outbox, bus, context);
    await settle();
    expect(reaction.handled).toBe(1);
    expect(await outbox.pending()).toHaveLength(1);

    reaction.finish();
    await relay;
    expect(await outbox.pending()).toHaveLength(0);
  });

  it('does not hand a fact to its reaction a second time while the first delivery is still running', async () => {
    await outbox.append([Stored.set({ n: 1 })]);

    const first = relayOutbox(outbox, bus, context);
    await settle();
    // Another commit relays what is pending while the reaction is still running: the entry is in flight, not new.
    const second = relayOutbox(outbox, bus, context);
    await settle();
    expect(reaction.handled).toBe(1);

    reaction.finish();
    await Promise.all([first, second]);
    expect(await outbox.pending()).toHaveLength(0);
  });

  it('keeps a fact whose reaction failed pending, and hands it again to that subscriber only', async () => {
    const told = new Gated();
    const refused = new Gated();
    const both = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await both.subscribe(Stored.name, told);
    await both.subscribe(Stored.name, refused);
    told.finish();
    refused.finish();
    await outbox.append([Stored.set({ n: 3 })]);

    refused.failing = true;
    await relayOutbox(outbox, both, context);
    expect(await outbox.pending()).toHaveLength(1);

    refused.failing = false;
    await relayOutbox(outbox, both, context);
    expect(await outbox.pending()).toHaveLength(0);
    expect([told.handled, refused.handled]).toEqual([1, 2]);
  });

  it('drops a fact that nobody subscribed to once it is relayed', async () => {
    const alone = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await outbox.append([Stored.set({ n: 2 })]);

    await relayOutbox(outbox, alone, context);
    expect(await outbox.pending()).toHaveLength(0);
    expect(reaction.handled).toBe(0);
  });
});
