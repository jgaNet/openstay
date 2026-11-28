/**
 * awaitOperation: waits for an operation's outcome, for at most a deadline.
 *
 * A command whose outcome is read later is answered `202 { operationId }` and followed at
 * `GET /operations/:id`. A command answered at once needs its outcome before the transport
 * answers: the transport publishes it as for any command, then waits here
 * (docs/adr/0053-who-reaches-a-command-is-said-once-and-the-transport-refuses-at-once.md; the
 * clean-ddd reference's AwaitOperation, ADR 36 there).
 *
 * The wait is on the operation's `settled`: the promise the outbox's relay acknowledges on, which
 * settles once every subscriber the message reached has finished with it. A command has one
 * subscriber, its handler (ARCH-ONE-HANDLER), so when it settles the operation carries the
 * handler's verdict: SUCCESS with the result, ERROR with the refusal.
 *
 * The deadline is a parameter with a default. Past it the operation is returned as it is, still
 * PENDING, and the caller answers what a command whose outcome is read later answers: the 202 and
 * the id. Nothing is cancelled: the handler finishes and the Tracker records it. A bus that cannot
 * tell when a message was handled (no `settled`) is answered the same way, at once.
 *
 * It is a mechanic, not a rule: it knows no vocabulary and decides nothing.
 */

import { IEvent } from '@Architecture/Domain';
import { IOperation, OperationStatus } from '@Architecture/Application/Operation';

/** How long a caller answered at once waits for a command's outcome, by default. */
export const DEFAULT_OUTCOME_TIMEOUT_MS = 15_000;

/** Whether the operation has reached its outcome: its handler decided it, one way or the other. */
export function hasOutcome(operation: IOperation<IEvent<unknown>>): boolean {
  return operation.status === OperationStatus.SUCCESS || operation.status === OperationStatus.ERROR;
}

/**
 * Resolves with the operation once its handler has decided it, or once `timeoutMs` has passed,
 * whichever comes first; the status says which. The operation is the same object the bus handed
 * out: a handler that finishes after the deadline still fills it in.
 */
export async function awaitOperation<T extends IEvent<unknown>>(
  operation: IOperation<T>,
  { timeoutMs = DEFAULT_OUTCOME_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<IOperation<T>> {
  if (hasOutcome(operation) || !operation.settled) return operation;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>(resolve => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    await Promise.race([operation.settled, deadline]);
  } finally {
    clearTimeout(timer);
  }
  return operation;
}
