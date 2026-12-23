/**
 * CommandHandler is the base class of every use case that changes state (the "C" of CQRS).
 *
 * A concrete handler only writes `execute()`: load an aggregate, call a behaviour on it,
 * save it, publish its events. Everything else that every command needs is done once, here:
 *
 * 1. `guard()`  - authorization: may this caller run this command at all?
 * 2. logging    - what ran, and whether it failed
 * 3. transaction - `execute()` runs inside the context's unit of work when there is one
 * 4. safety net - an unexpected throw becomes a failed Result instead of a crash
 * 5. retry      - a concurrency conflict is re-read and re-decided in a new transaction, up to
 *                 CONFLICT_ATTEMPTS times; the last conflict is the refusal (ADR 25)
 * 6. asking     - what `ask()` asks another system is asked before the transaction opens, once (ADR 205)
 * 7. once       - a command the bus stored runs once under its operation's id, even run again after a stop (ADR 219)
 *
 * The handler is subscribed to its command on the event bus by the Module, so `handle()`
 * receives an Operation (the command plus its execution context) and marks it done.
 *
 * Who reaches the command is said once, here: a command needs a signed-in caller unless its
 * handler says `static readonly anonymous = true` (signing up, a provider's webhook). The
 * transport reads it and refuses a missing caller at once, before anything is published
 * (docs/adr/0053-who-reaches-a-command-is-said-once-and-the-transport-refuses-at-once.md).
 * What a signed-in caller may do with the command is still `guard()`'s and the aggregate's.
 *
 * Example: Contexts/Notes/Application/Commands/EditNote/EditNoteCommandHandler.ts
 *
 * Related components:
 * - {@link CommandEvent} - the command itself, a named payload
 * - {@link ExecutionContext} - who is calling, with which logger, bus and unit of work
 * - {@link AggregateRoot} - records the domain events that `publishDomainEvents` sends
 * - {@link Module} - registers and resolves command handlers
 */

import { CONFLICT_ATTEMPTS, EventHandler } from './EventHandler';
import { CommandEvent, ConcurrencyConflictException, IResult, Result, AggregateRoot } from '@Architecture/Domain';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IOperation } from '@Architecture/Application/Operation';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';

export abstract class CommandHandler<T extends CommandEvent<unknown>> extends EventHandler<T> {
  /** How many times `execute()` runs on a concurrency conflict before the conflict is the answer. */
  static readonly CONFLICT_ATTEMPTS = CONFLICT_ATTEMPTS;

  /** Whether a caller nobody signed in may reach this command: false unless the handler says so (ADR 53). */
  static readonly anonymous: boolean = false;

  /** Whether the command this handler decides may be asked for by an anonymous caller. */
  static isAnonymous(handler: CommandHandler<CommandEvent<unknown>>): boolean {
    return (handler.constructor as typeof CommandHandler).anonymous === true;
  }

  async handle(operation: IOperation<T>): Promise<IOperation<T>> {
    const { event, context } = operation;

    const guardResult = await this.guard(event, context);
    if (guardResult.isFailure()) {
      context.logger?.warn(`${event.name} refused: ${guardResult.error.message}`, { traceId: context.traceId });
      return operation.failed(guardResult.error);
    }

    context.logger?.info(`Executing ${event.name}`, { traceId: context.traceId });

    // A stored command runs once under its operation's id (ADR 219): one run again after its process stopped, whose first run had
    // committed, finds its record and changes nothing.
    const stored = operation.stored ? operation.id : null;
    const result = await this.askedOutside(event, context, () => this.executeUntilUncontended(event, context, stored));

    if (result.isFailure()) {
      context.logger?.warn(`${event.name} failed: ${result.error.message}`, { traceId: context.traceId });
      return operation.failed(result.error);
    }

    return operation.success(result.data);
  }

  /**
   * Authorization hook. Override it to refuse callers who may not run this command.
   * Business rules about *what* they may do to *which* object belong in the aggregate.
   */
  protected async guard(_: T, __: ExecutionContext): Promise<IResult<unknown>> {
    return Result.ok();
  }

  /**
   * The key under which this command runs once, ever, or null (the default) for a command that may run any number of times
   * (ADR 203). With a key, the run is recorded in the inbox inside the command's transaction, with its writes: a second run under
   * the same key, from this process or another, after a crash or a retry, finds the record, changes nothing and succeeds with no
   * answer; a run that fails or rolls back records nothing, and the key may run again.
   */
  protected runKey(_event: T): string | null {
    return null;
  }

  /** The use case. Implement it in each concrete handler. */
  abstract execute(event: T, context: ExecutionContext): Promise<IResult<unknown>>;

  /**
   * Sends every domain event the aggregate recorded during `execute()`.
   * The events are taken from the aggregate now but published only once the surrounding
   * transaction is committed, so listeners never see facts that end up rolled back.
   */
  protected publishDomainEvents(aggregate: AggregateRoot, context: ExecutionContext): void {
    publishDomainEvents(aggregate, context);
  }

  /**
   * The use case in its transaction; again, from a fresh read, when the first run lost a race
   * (ADR 25). `execute()` loads the aggregate, so the second run re-decides the rule on what the
   * other writer left; nothing is re-applied blindly. A failed attempt rolled back and dropped
   * its events, like any failed Result.
   */
  private async executeUntilUncontended(
    event: T,
    context: ExecutionContext,
    storedId: string | null = null,
  ): Promise<IResult<unknown>> {
    const attempts = (this.constructor as typeof CommandHandler).CONFLICT_ATTEMPTS;
    for (let attempt = 1; ; attempt++) {
      const result = await context.withTransaction(async () => {
        const key = this.runKey(event);
        const unitOfWork = context.unitOfWork;
        if (key !== null && unitOfWork && !(await unitOfWork.receive(`ran:${event.name}`, key))) {
          context.logger?.info(`${event.name} ran already under its key; nothing to do`, { traceId: context.traceId });
          return Result.ok(undefined);
        }
        if (
          key === null &&
          storedId !== null &&
          unitOfWork &&
          !(await unitOfWork.receive(`command:${event.name}`, storedId))
        ) {
          context.logger?.info(`${event.name} ran already under its operation; nothing to do`, {
            traceId: context.traceId,
          });
          return Result.ok(undefined);
        }
        return this.safeExecute(event, context);
      });
      const conflict = result.isFailure() && result.error instanceof ConcurrencyConflictException;
      if (!conflict || attempt >= attempts) return result;
      context.logger?.info(`${event.name} lost a race (attempt ${attempt} of ${attempts}); reading again`, {
        traceId: context.traceId,
      });
    }
  }

  private async safeExecute(event: T, context: ExecutionContext): Promise<IResult<unknown>> {
    try {
      return await this.execute(event, context);
    } catch (error) {
      // A transaction that lost a race to another one (ADR 217) is a conflict, run again; anything else is unexpected.
      if (error instanceof ConcurrencyConflictException) return Result.fail(error);
      context.logger?.error(`Unexpected error in ${event.name}`, error, { traceId: context.traceId });
      return Result.fail(error);
    }
  }
}
