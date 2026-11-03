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
 * transaction. Delivery is therefore at least once: a relay may hand a fact out again after a
 * crash, and the inbox (`Inbox`, below) makes the second delivery a no-op for each reaction, so
 * that a reaction's effects happen once (ADR 44).
 *
 * Implementations: Infrastructure/PostgreSQL/PostgresOutbox.ts, the database's; and
 * Infrastructure/Outbox/InMemoryOutbox.ts, an in-memory store the in-memory unit of work
 * snapshots and restores with the others.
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
  append(events: Event<unknown>[]): OutboxEntry[];
  /** What is durable and not yet published, oldest first. */
  pending(): Promise<OutboxEntry[]>;
  /** Acknowledges a delivery: the entry will not be published again. */
  markPublished(id: string): Promise<void>;
}

/**
 * The messages each reaction has handled, durably (ADR 44). A reaction claims a message inside its own transaction:
 * the claim commits with what the reaction saves, and is undone with it when the reaction fails. `claim` answers
 * true when the message is new to the subscriber, false when the subscriber has handled it before.
 */
export interface Inbox {
  claim(subscriber: string, messageId: string): Promise<boolean>;
}

/**
 * The entries handed to the bus whose reactions have not all finished yet, by id. Process-wide and
 * not per outbox: a durable outbox is a table, and an adapter built for each unit of work is a new
 * object over the same entries, which a guard kept per object would not recognise. An entry's id
 * is unique, so the id alone names it.
 */
const onTheirWay = new Set<string>();

/**
 * Publishes every pending entry through the bus, with the entry's id as the message's id, and
 * marks it published once every reaction it reached has committed (the operation's
 * `delivered`), never sooner: a process that dies while a reaction runs leaves the entry pending,
 * and the next relay hands it out again, to the subscribers that had not handled it yet. An
 * entry whose reaction failed stays pending too, for the next relay; one still on its way is
 * not handed out a second time meanwhile. A publication that throws leaves the entry pending,
 * and the relay goes on with the next entry: one fact that cannot go out does not hold the
 * others. The context's relay after each commit and the bootstrap's at start are the two callers.
 * Resolves to the entries handed to the bus.
 */
export async function relayOutbox(
  outbox: Outbox,
  eventBus: EventBus,
  context: ExecutionContext,
): Promise<OutboxEntry[]> {
  const handed: OutboxEntry[] = [];
  const acknowledgements: Promise<void>[] = [];
  for (const entry of await outbox.pending()) {
    if (onTheirWay.has(entry.id)) continue;
    try {
      const delivered = eventBus.publish(entry.event, context, entry.id)?.delivered;
      handed.push(entry);
      if (!delivered) {
        await outbox.markPublished(entry.id);
        continue;
      }
      onTheirWay.add(entry.id);
      acknowledgements.push(
        delivered
          .then(async everyOne => {
            if (everyOne) await outbox.markPublished(entry.id);
          })
          .catch(error => context.logger?.error(`Outbox entry ${entry.id} (${entry.event.name}) stays pending`, error))
          .finally(() => onTheirWay.delete(entry.id)),
      );
    } catch (error) {
      context.logger?.error(`Outbox entry ${entry.id} (${entry.event.name}) stays pending`, error, {
        traceId: context.traceId,
      });
    }
  }
  // The relay answers once the reactions it started have finished: a command's caller finds their effects in place.
  await Promise.all(acknowledgements);
  return handed;
}
