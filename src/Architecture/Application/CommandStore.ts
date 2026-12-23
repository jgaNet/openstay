import { Event } from '@Architecture/Domain';

import { ExecutionContextOptions } from './ExecutionContext';

/**
 * The commands asked for and not yet decided (ADR 219): a command is stored, with who asked for it and under which trace, before
 * the transport answers that it was accepted, and forgotten once its handler has decided it, one way or the other. A process that
 * stops between the two leaves the command stored; once the claim of that process has lapsed, another one takes the command and
 * runs it again, under the same id, so that the operation the client follows reaches its outcome instead of waiting forever.
 *
 * A refusal is an outcome: the command is forgotten as when it succeeds. Only a command whose handler never finished is run again.
 *
 * Implementations: Infrastructure/Postgres/PostgresCommandStore.ts; without a database, nothing is stored and the bus is used as
 * it is (Infrastructure/EventBus/DurableCommandBus.ts decorates it only when there is a store).
 */

/** A command stored and not yet decided: the id its operation carries, the command, and the caller it runs for. */
export interface StoredCommand {
  id: string;
  event: Event<unknown>;
  traceId: string;
  auth: ExecutionContextOptions['auth'];
}

export interface CommandStore {
  /** Stores the command, committed at once and claimed by this process, before anything runs it. */
  store(command: StoredCommand): Promise<void>;
  /**
   * The stored commands no process answers for any more (the one that stored them stopped, or has held them past their claim),
   * oldest first, now claimed by this process; two processes asking at once never take the same command.
   */
  lapsed(): Promise<StoredCommand[]>;
  /** Forgets a command its handler decided: it will not be run again. */
  done(id: string): Promise<void>;
  /**
   * Gives back the commands this process still holds, as it stops (ADR 221): their claim lapses now, so that another process takes
   * them at once instead of when it would have lapsed. Resolves with how many it gave back.
   */
  release(): Promise<number>;
}
