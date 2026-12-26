import { v4 as uuidv4 } from 'uuid';

import { Event, IResult } from '@Architecture/Domain';
import {
  CommandHandler,
  CommandStore,
  EventBus,
  EventHandler,
  ExecutionContext,
  ExecutionContextOptions,
  IOperation,
} from '@Architecture/Application';

/**
 * The names of a payload's fields that hold a secret: a password, a one-time code, a recovery code, a token or a link's secret. A
 * command that carries one is never written to the store (ADR 219): it is run as before, from memory, and is lost if its process
 * stops before deciding it. Those are the sign-in and verification steps, answered at once to a caller who is still there.
 */
const SECRET_FIELDS = new Set(['password', 'secret', 'token', 'code', 'recoveryCode']);

/** Whether the command's payload holds a secret, at its first level. */
export function carriesSecret(event: Event<unknown>): boolean {
  const payload = event.payload;
  if (payload === null || typeof payload !== 'object') return false;
  return Object.keys(payload).some(key => SECRET_FIELDS.has(key));
}

/**
 * Decorates a bus so that a command is durable before it runs (ADR 219). A command published fresh — from a route, a tool, a job —
 * is stored first, with its caller and its trace, under the id its operation carries; its handler waits for the store, and the
 * operation's `stored` says when it is through, which the transport waits for before it answers `202`. Once the handler has
 * decided the command, success or refusal, it is forgotten. A process that stops before leaves it stored: `recover()`, run at the
 * start, on every process's timer and when another process wakes this one (ADR 221), takes the commands whose claim lapsed and publishes them again under the same id,
 * for the caller who asked, so that the operation the client follows ends.
 *
 * A fact, a message relayed from the outbox (it carries its id) and a command that carries a secret are published as they are.
 * Which names are commands is learned when their handlers subscribe: a command has one handler, a `CommandHandler`.
 */
export class DurableCommandBus implements EventBus {
  /** The names whose handler is a command handler: what this bus stores. */
  readonly #commands = new Set<string>();
  /**
   * The store's promise of each command published and not yet handed to its handler, by id: the bus in this process may hand the
   * command to its handler during `publish()`, before the operation it answers can carry it.
   */
  readonly #storing = new Map<string, Promise<void>>();
  /** The forgetting of each command decided and still stored: the bus is idle only once its commands are forgotten too. */
  readonly #forgetting = new Set<Promise<void>>();

  constructor(
    private readonly bus: EventBus,
    private readonly store: CommandStore,
    private readonly options: {
      /** The context a recovered command runs in, for its caller and its trace: one a request would get. */
      contextOf: (traceId: string, auth: ExecutionContextOptions['auth']) => ExecutionContext;
      /** Whether the operation already reached its outcome: a command whose outcome was recorded is not run again. */
      decided?: (id: string) => Promise<boolean>;
      /** Wakes the other processes once this one gave back commands, so that one takes them now (ADR 221). */
      wake?: () => Promise<void>;
    },
  ) {}

  connect(): Promise<void> {
    return this.bus.connect();
  }

  /** Idle once the bus it wraps is, and every command it decided is forgotten. */
  async idle(): Promise<void> {
    await (this.bus.idle?.() ?? Promise.resolve());
    while (this.#forgetting.size) await Promise.all([...this.#forgetting]);
  }

  /** The bus it wraps records the operations: a 202 waits for the first record through it (ADR 220). */
  recorded(operationId: string): Promise<void> {
    return this.bus.recorded?.(operationId) ?? Promise.resolve();
  }

  publish<T>(event: Event<T>, context: ExecutionContext, messageId?: string): IOperation<Event<T>> {
    if (messageId !== undefined || !this.#commands.has(event.name) || carriesSecret(event))
      return this.bus.publish(event, context, messageId);
    const id = uuidv4();
    const stored = this.store.store({ id, event, traceId: context.traceId, auth: { ...context.auth } });
    // A store that fails is the operation's failure, said by the handler's wait; nobody else awaits it then.
    stored.catch(() => undefined);
    return this.#publishStored(event, context, id, stored);
  }

  /** Publishes a stored command under its id, and forgets it once its handler has decided it. */
  #publishStored<T>(
    event: Event<T>,
    context: ExecutionContext,
    id: string,
    stored: Promise<void>,
  ): IOperation<Event<T>> {
    this.#storing.set(id, stored);
    let operation: IOperation<Event<T>>;
    try {
      operation = this.bus.publish(event, context, id);
    } finally {
      this.#storing.delete(id);
    }
    operation.stored = stored;
    const forgotten: Promise<void> = (async () => {
      try {
        await stored;
      } catch {
        return;
      }
      await operation.settled;
      await this.store.done(id);
    })()
      .catch(error =>
        context.logger?.error(`The command ${id} (${event.name}) stays stored`, error, { traceId: context.traceId }),
      )
      .finally(() => this.#forgetting.delete(forgotten));
    this.#forgetting.add(forgotten);
    return operation;
  }

  async subscribe<T>(channel: Event<T>['name'], handler: EventHandler<Event<T>>): Promise<void> {
    if (!(handler instanceof CommandHandler)) return this.bus.subscribe(channel, handler);
    this.#commands.add(channel);
    return this.bus.subscribe(channel, new StoredFirst(handler, id => this.#storing.get(id)));
  }

  /**
   * Gives back the commands this process stored and did not decide, as it stops, and wakes the other processes to take them now
   * (ADR 221) rather than once their claim would have lapsed. One still running here and committed meanwhile is run once all the
   * same: its operation's id is in the inbox. Resolves with how many it gave back.
   */
  async release(): Promise<number> {
    const released = await this.store.release();
    if (released > 0) await this.options.wake?.();
    return released;
  }

  /**
   * Runs again the commands whose process stopped before deciding them, under their ids and for their callers. One whose outcome
   * was recorded meanwhile is only forgotten. Resolves with the ids it published; it does not wait for their handlers.
   */
  async recover(): Promise<string[]> {
    const published: string[] = [];
    for (const command of await this.store.lapsed()) {
      if (await this.options.decided?.(command.id).catch(() => false)) {
        await this.store.done(command.id);
        continue;
      }
      const context = this.options.contextOf(command.traceId, command.auth);
      context.logger?.warn(`The command ${command.id} (${command.event.name}) is run again: its process stopped`, {
        traceId: command.traceId,
      });
      this.#publishStored(command.event, context, command.id, Promise.resolve());
      published.push(command.id);
    }
    return published;
  }
}

/** A command handler that runs only once its command is stored; a command that could not be stored is failed, and runs nowhere. */
class StoredFirst<T extends Event<unknown>> extends EventHandler<T> {
  constructor(
    private readonly inner: EventHandler<T>,
    private readonly storing: (id: string) => Promise<void> | undefined,
  ) {
    super();
  }

  async handle(operation: IOperation<T>): Promise<IOperation<T>> {
    // Read now, during the publish that hands the command over: the operation carries it only once that publish has returned.
    const stored = operation.stored ?? this.storing(operation.id);
    if (stored) {
      operation.stored = stored;
      try {
        await stored;
      } catch (error) {
        return operation.failed(error);
      }
    }
    return this.inner.handle(operation);
  }

  execute(event: T, context: ExecutionContext): Promise<IResult<unknown>> {
    return this.inner.execute(event, context);
  }
}
