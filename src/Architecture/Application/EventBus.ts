/**
 * EventBus: publishes events and routes them to the handlers subscribed to their name.
 *
 * Publishing returns an Operation: a handle on the asynchronous processing of that event,
 * which the Tracker context records so a client can poll `GET /v1/operations/:id`.
 *
 * Implementations: Infrastructure/EventBus/InMemoryEventBus.ts (plain in-process emitter)
 * and Contexts/Tracker/Infrastructure/TrackedEventBus.ts (a decorator that records every operation).
 */

import { Event } from '@Architecture/Domain';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IOperation } from '@Architecture/Application/Operation';

export interface EventBus {
  /**
   * Connects to the event infrastructure (if needed)
   */
  connect(): Promise<void>;

  /**
   * Publishes an event to the event bus
   * @param event The event to dispatch
   * @param context The execution context of the caller, carried to the handlers
   * @param messageId The message's id when the event is relayed from the outbox (its entry's id): a
   * subscriber that already handled it is not handed it again (ADR 24). A fresh id otherwise.
   * @returns The operation tracking the event
   */
  publish<T>(event: Event<T>, context: ExecutionContext, messageId?: string): IOperation<Event<T>>;

  /**
   * Subscribes to an event
   * @param event The event name to subscribe to
   * @param eventHandler The handler for the event
   */
  subscribe<T>(event: Event<T>['name'], eventHandler: EventHandler<Event<T>>): Promise<void>;

  /**
   * Resolves once no handler of this process is running, the ones a running handler starts included: what a stop waits for
   * before it closes the database (ADR 202). A bus whose handlers run elsewhere has nothing to wait for.
   */
  idle?(): Promise<void>;

  /**
   * Resolves once the operation's first record is stored, where any process sharing the store reads it: what a `202 { operationId }`
   * waits for, so that the client's next request finds the operation on whichever copy of the API it reaches (ADR 220). A bus that
   * records nothing has nothing to wait for.
   */
  recorded?(operationId: string): Promise<void>;
}
