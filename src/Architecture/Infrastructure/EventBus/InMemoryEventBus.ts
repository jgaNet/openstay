import { v4 as uuidv4 } from 'uuid';

import { Event, Result } from '@Architecture/Domain';
import {
  Clock,
  CommandHandler,
  EventBus,
  EventHandler,
  ExecutionContext,
  IEventEmitter,
  IOperation,
  OperationStatus,
} from '@Architecture/Application';

/**
 * A process-local bus on top of Node's EventEmitter. Publishing returns an Operation whose
 * status and result the handler fills in; the Tracker context records those (see
 * Contexts/Tracker/Infrastructure/TrackedEventBus.ts, which decorates this bus).
 *
 * Delivery is idempotent per subscriber (ADR 24): a message relayed from the outbox carries its
 * entry's id, and a subscriber that already handled that id — and did not fail — is not handed
 * it again. The inbox is the bus's, not each handler's, so a reaction stays a plain `execute()`;
 * a reaction that failed is handed the message again, which is what at-least-once is for.
 */
export class InMemoryEventBus implements EventBus {
  #eventEmitter: IEventEmitter;
  /** Per subscription, the ids of the messages it handled: the inbox. */
  #delivered: Map<number, Set<string>> = new Map();
  /** Per published operation, the reactions it is waiting on (see `settled`). */
  #handling = new WeakMap<object, Promise<boolean>[]>();
  #subscriptions = 0;
  /** The handlers running now, for `idle`. */
  #running = new Set<Promise<boolean>>();
  /** How many subscribers each channel and handler class has had: part of a subscriber's key, stable across restarts. */
  #subscribers = new Map<string, number>();

  /** When an operation was created and finished: the application's clock (DOMAIN-ONE-CLOCK). */
  #clock: Clock;

  constructor({ eventEmitter, clock }: { eventEmitter: IEventEmitter; clock: Clock }) {
    this.#eventEmitter = eventEmitter;
    this.#clock = clock;
  }

  /** Nothing to connect to: the emitter is in this process. */
  async connect() {}

  publish<T>(event: Event<T>, context: ExecutionContext, messageId?: string): IOperation<Event<T>> {
    const operation: IOperation<Event<T>> = {
      id: messageId ?? uuidv4(),
      status: OperationStatus.PENDING,
      event,
      context,
      createdAt: this.#clock(),
      failed: error => {
        operation.status = OperationStatus.ERROR;
        operation.result = Result.fail(error);
        operation.finishedAt = this.#clock();
        return operation;
      },
      success: value => {
        operation.status = OperationStatus.SUCCESS;
        operation.result = Result.ok(value);
        operation.finishedAt = this.#clock();
        return operation;
      },
      sent: () => {
        operation.status = OperationStatus.SENT;
        return operation;
      },
    };

    // Each subscriber that takes the message adds its reaction here, synchronously, during the emit.
    const handling: Promise<boolean>[] = [];
    this.#handling.set(operation, handling);
    this.#eventEmitter.emit(event.name, operation);
    operation.settled = Promise.all(handling).then(each => each.every(Boolean));

    return operation;
  }

  async subscribe<T>(channel: Event<T>['name'], eventHandler: EventHandler<Event<T>> | CommandHandler<Event<T>>) {
    const subscription = this.#subscriptions++;
    const inbox = new Set<string>();
    this.#delivered.set(subscription, inbox);
    const base = `${channel}>${eventHandler.constructor.name}`;
    const ordinal = this.#subscribers.get(base) ?? 0;
    this.#subscribers.set(base, ordinal + 1);
    const subscriber = `${base}#${ordinal}`;
    // The channel is the event's name: what arrives on it is that event, which the emitter cannot know.
    this.#eventEmitter.addListener(channel, emitted => {
      const operation = emitted as IOperation<Event<T>>;
      const handling = this.#handling.get(operation);
      if (inbox.has(operation.id)) {
        operation.sent();
        handling?.push(Promise.resolve(true));
        return;
      }
      // Each subscriber's own verdict (ADR 13): the operation is one for every subscriber, so its
      // status says how the last of them ended, not how this one did. A delivery is the operation,
      // with `failed` noting that this subscriber failed.
      let succeeded = true;
      const delivery: IOperation<Event<T>> = Object.assign(Object.create(operation) as IOperation<Event<T>>, {
        subscriber,
        failed: (error: unknown) => {
          succeeded = false;
          return operation.failed(error);
        },
      });
      const finished = eventHandler.handle(delivery).then(
        () => {
          if (succeeded) inbox.add(operation.id);
          return succeeded;
        },
        () => false,
      );
      this.#running.add(finished);
      void finished.finally(() => this.#running.delete(finished));
      handling?.push(finished);
    });
  }

  /** Waits for every running handler, and for those they start meanwhile, to end (ADR 202). */
  async idle(): Promise<void> {
    while (this.#running.size > 0) await Promise.allSettled([...this.#running]);
  }
}
