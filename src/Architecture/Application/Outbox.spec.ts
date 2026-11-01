import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { DomainEvent, Result } from '@Architecture/Domain';
import { EventHandler, ExecutionContext, relayOutbox } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';

class Greeted extends DomainEvent<{ name: string }> {}

/** A reaction that ends only when the spec lets it: what a crash in the middle of one would interrupt. */
class Held extends EventHandler<Greeted> {
  seen: string[] = [];
  release: () => void = () => undefined;
  async execute(event: Greeted) {
    this.seen.push(event.payload.name);
    await new Promise<void>(resolve => (this.release = resolve));
    return Result.ok();
  }
}

const settle = () => new Promise(resolve => setImmediate(resolve));

/** ADR 9: an entry is acknowledged once its reactions have ended, so a crash before they commit loses nothing. */
describe('relayOutbox', () => {
  it('keeps an entry pending while a reaction to it runs, hands it to nobody twice meanwhile, and acknowledges it after', async () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter() });
    const held = new Held();
    await bus.subscribe(Greeted.name, held);
    const outbox = new InMemoryOutbox();
    const context = new ExecutionContext({ traceId: 'relay', eventBus: bus, auth: {} });
    outbox.append([Greeted.set({ name: 'alice' })]);

    relayOutbox(outbox, bus, context);
    await settle();
    expect(held.seen).toEqual(['alice']);
    expect(outbox.pending()).toHaveLength(1);

    relayOutbox(outbox, bus, context);
    await settle();
    expect(held.seen).toEqual(['alice']);

    held.release();
    await settle();
    expect(outbox.pending()).toEqual([]);
  });

  it('acknowledges at once an entry nobody subscribes to', () => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter() });
    const outbox = new InMemoryOutbox();
    outbox.append([Greeted.set({ name: 'bob' })]);
    relayOutbox(outbox, bus, new ExecutionContext({ traceId: 'relay', eventBus: bus, auth: {} }));
    expect(outbox.pending()).toEqual([]);
  });
});
