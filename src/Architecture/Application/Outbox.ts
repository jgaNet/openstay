/**
 * The transactional outbox (ADR 24): the facts a transaction makes durable with the state they
 * describe, published after the commit by a relay. A domain event is never published from
 * memory alone: `publishDomainEvents()` appends it here at commit, inside the transaction, so a
 * rollback drops it with the writes it described, and `ExecutionContext.withTransaction()`
 * relays what is pending once the commit is through. A process that dies between the commit
 * and the relay delays the fact until the next relay — the next commit, or the application's
 * start — instead of losing it.
 *
 * The outbox is the unit of work's (`UnitOfWork.outbox`), since it lives and dies with the
 * transaction, and one per process, since a relay publishes whatever is pending, whoever
 * stored it. Delivery is therefore at least once; the bus delivers a message it already
 * delivered to a subscriber once only, by the entry's id, which travels as the message's id.
 *
 * Implementations: Infrastructure/Outbox/InMemoryOutbox.ts, an in-memory store the in-memory
 * unit of work snapshots and restores with the others.
 */

import type { Event } from '@Architecture/Domain';
import type { EventBus } from '@Architecture/Application/EventBus';
import type { ExecutionContext } from '@Architecture/Application/ExecutionContext';

/** A fact made durable and not yet published: the id the message will carry, and the event. */
export interface OutboxEntry {
  id: string;
  event: Event<unknown>;
}

export interface Outbox {
  /** Stores the events with the transaction's writes, to be rolled back with them. The entries, in order. */
  append(events: Event<unknown>[]): Promise<OutboxEntry[]>;
  /**
   * What is durable and not yet published, oldest first, that this process may deliver: an outbox shared by several processes
   * claims the entries it answers for a while, so that another process does not deliver them at the same time (ADR 184).
   */
  pending(): Promise<OutboxEntry[]>;
  /** Acknowledges a delivery: the entry will not be published again. */
  markPublished(id: string): Promise<void>;
  /** Gives back an entry whose delivery failed: any process may deliver it again at its next relay. */
  release(id: string): Promise<void>;
}

/**
 * The entries this process is delivering right now. A reaction's own commit relays what is pending,
 * and a fact still being handled is pending until it is: without this, that relay would hand the
 * same entry to its subscribers a second time.
 */
const inDelivery = new Set<string>();

/**
 * Publishes every pending entry through the bus, with the entry's id as the message's id, and
 * marks it published once every subscriber's reaction has committed (ADR 11, ADR 13). Until then
 * the entry stays in the outbox, so a crash while a reaction runs delays the fact to the next relay
 * instead of losing it; an entry whose reaction failed stays pending too, and the next relay hands
 * it only to the subscriber that failed (the inbox skips the others). A
 * publication that throws leaves the entry pending, and the relay goes on with the next entry:
 * one fact that cannot go out does not hold the others. The context's relay after each commit
 * and the bootstrap's at start are the two callers. With several processes on one outbox, each
 * relays the entries it claimed (ADR 184), and gives back one whose delivery failed.
 */
export async function relayOutbox(
  outbox: Outbox,
  eventBus: EventBus,
  context: ExecutionContext,
): Promise<OutboxEntry[]> {
  const published: OutboxEntry[] = [];
  for (const entry of await outbox.pending()) {
    if (inDelivery.has(entry.id)) continue;
    inDelivery.add(entry.id);
    try {
      const operation = eventBus.publish(entry.event, context, entry.id);
      const everyOne = await operation.settled;
      if (everyOne !== false) {
        await outbox.markPublished(entry.id);
        published.push(entry);
      } else {
        await outbox.release(entry.id);
      }
    } catch (error) {
      await outbox.release(entry.id).catch(() => undefined);
      context.logger?.error(`Outbox entry ${entry.id} (${entry.event.name}) stays pending`, error, {
        traceId: context.traceId,
      });
    } finally {
      inDelivery.delete(entry.id);
    }
  }
  return published;
}
