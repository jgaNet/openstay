/**
 * EventHandler: reacts to an event. It is the base of every listener in the application
 * layer, and the parent of CommandHandler.
 *
 * A domain event handler stays inside its context and typically logs, updates a read model
 * or publishes an integration event for other contexts:
 * Contexts/Notes/Application/Events/NoteSharedHandler.ts
 *
 * An integration event handler lives in the receiving context and translates the foreign
 * event into a local command or service call:
 * Contexts/Notifications/Application/Events/NoteSharedIntegrationEventHandler.ts
 *
 * A reaction is awaited and its outcome recorded on the operation (SENT, or ERROR with the
 * failure), so a listener that fails is visible in the trace (see Tracker) instead of
 * vanishing as an unhandled rejection. It cannot undo the fact it reacted to: the event was
 * published after the commit (ADR 3), and a failed reaction is the listener's problem to
 * retry or report, never the publisher's.
 *
 * A reaction runs in a transaction of its own (ADR 30), opened here, in a context of its own
 * (`context.forReaction()`): what it saves, and the facts it records or publishes, commit
 * together or not at all, and go out through the outbox after the commit, like a command's.
 * So `execute()` saves, calls `publishDomainEvents()` for an aggregate it changed and
 * `publishIntegrationEvent()` for a fact it tells other contexts, and returns a failed Result
 * to undo all of it. It is not made idempotent by hand: all or nothing, one id per fact, and
 * the bus's inbox hand a fact to a reaction once.
 *
 * What a handler asks another system — a channel manager, a geocoder, an address someone else serves — it asks in `ask()`,
 * before its transaction opens, and reads the answer in `execute()` with `answerOf()` (ADR 205): the transaction, and the write
 * lock it holds, never waits on a system the application does not control. `execute()` decides again on what it reads in its
 * transaction, and may refuse what was asked; the answer is asked once, and a conflict's retry reads it again.
 */

import { ConcurrencyConflictException, Event, IResult, Result } from '@Architecture/Domain';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IOperation } from '@Architecture/Application/Operation';

/** How many times a command or a reaction runs on a concurrency conflict before the conflict is the answer (ADR 25, ADR 217). */
export const CONFLICT_ATTEMPTS = 3;

export abstract class EventHandler<T extends Event<unknown>> {
  /** The answers `ask()` gave, by the message they were asked for, until its handling ends. */
  readonly #answers = new WeakMap<object, IResult<unknown>>();

  async handle(operation: IOperation<T>): Promise<IOperation<T>> {
    const { event } = operation;
    const context = operation.context.forReaction();
    try {
      const result = await this.askedOutside(event, context, () => this.deliverUntilUncontended(operation, context));
      if (result.isFailure()) {
        context.logger?.warn(`${this.constructor.name} failed on ${event.name}: ${result.error.message}`, {
          traceId: context.traceId,
        });
        return operation.failed(result.error);
      }
      return operation.sent();
    } catch (error) {
      context.logger?.error(`Unexpected error in ${this.constructor.name} on ${event.name}`, error, {
        traceId: context.traceId,
      });
      return operation.failed(error);
    }
  }

  /**
   * The reaction in its transaction; again, from a fresh read, when it lost a race to another transaction (ADR 217), as many times
   * as a command (ADR 25): its transaction rolled back, so nothing is applied twice.
   */
  private async deliverUntilUncontended(
    operation: IOperation<T>,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    for (let attempt = 1; ; attempt++) {
      const result = await context.withTransaction(async () => {
        try {
          return await this.deliver(operation, context);
        } catch (error) {
          if (error instanceof ConcurrencyConflictException) return Result.fail(error);
          throw error;
        }
      });
      const conflict = result.isFailure() && result.error instanceof ConcurrencyConflictException;
      if (!conflict || attempt >= CONFLICT_ATTEMPTS) return result;
      context.logger?.info(`${this.constructor.name} lost a race on ${operation.event.name}; reading again`, {
        traceId: context.traceId,
      });
    }
  }

  /**
   * The reaction, once per message: the subscriber's record of the message is written in the reaction's own
   * transaction, so it commits or rolls back with the reaction's writes, and a message already handled, here or
   * in another process, is not run again (ADR 24, docs/adr/0044-the-state-is-kept-in-postgresql.md).
   */
  private async deliver(operation: IOperation<T>, context: ExecutionContext): Promise<IResult<unknown>> {
    const { unitOfWork } = context;
    if (operation.subscriber && unitOfWork && !(await unitOfWork.receive(operation.subscriber, operation.id))) {
      return Result.ok();
    }
    return this.execute(operation.event, context);
  }

  /**
   * What the handler asks another system for this message, before its transaction opens (ADR 205): it reads what it needs to know
   * whether to ask, and asks; the answer, a refusal included, is what `answerOf()` gives `execute()`. Nothing by default. It writes
   * nothing the transaction would have to undo: a record kept beside it (`autonomous()`) at most.
   */
  protected async ask(_event: T, _context: ExecutionContext): Promise<IResult<unknown>> {
    return Result.ok(undefined);
  }

  /**
   * The answer `ask()` gave for this message before the transaction opened; asked now, when `execute()` is called on its own, as a
   * test calls it.
   */
  protected async answerOf<A>(event: T, context: ExecutionContext): Promise<IResult<A>> {
    const answer = this.#answers.get(event) ?? (await this.ask(event, context));
    return answer as IResult<A>;
  }

  /** Asks, outside any transaction, then runs `work` with the answer kept for `execute()`; forgets it once the work ends. */
  protected async askedOutside<R>(event: T, context: ExecutionContext, work: () => Promise<R>): Promise<R> {
    let answer: IResult<unknown>;
    try {
      answer = await this.ask(event, context);
    } catch (error) {
      context.logger?.error(`Unexpected error while ${this.constructor.name} asked for ${event.name}`, error, {
        traceId: context.traceId,
      });
      answer = Result.fail(error);
    }
    this.#answers.set(event, answer);
    try {
      return await work();
    } finally {
      this.#answers.delete(event);
    }
  }

  /** The reaction. Implement it in each concrete handler. */
  abstract execute(event: T, context: ExecutionContext): Promise<IResult<unknown>>;
}
