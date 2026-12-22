import { IOperation, OperationStatus } from '@Architecture/Application';
import { CommandEvent, Exception, IEvent, IResult } from '@Architecture/Domain';

/**
 * The mechanics of running an operation on an approval (ADR 100, ADR 119, ADR 142), the same in every context that asks Accounts for
 * one: what an operation runs on, what its outcome says of the approval, and the three steps — use the approval before the operation,
 * run it, settle the approval with its outcome. Each context still owns its port (`IApprovals`, of this shape), its adapter over
 * Accounts and its refusals (`ApprovalNotFound`, `ApprovalMismatch`… in its own words, ADR 100): only the steps are shared.
 */

/** What an operation runs on: the intention's id, and the arguments beside it, by name (ADR 119). */
export interface ApprovalIntention {
  id: string;
  arguments: Record<string, unknown>;
}

/** What an operation's outcome says of the approval it ran on (ADR 119). */
export type ApprovalOutcome =
  { status: 'executed'; result: unknown } | { status: 'failed'; error: { name: string; status: number } };

/** The approval of an engaging operation, as a context's port answers it: used once, given back, settled with the outcome. */
export interface ApprovalUses {
  /**
   * Uses the approval for `operation` on `intention`: its id, and the arguments the operation runs with beside it, by the names the
   * approval carries them under (ADR 119); an argument other than the one the person read is a mismatch. `clientId` is the client
   * the operation runs for, null when the person calls themselves: a client uses only an approval it asked for (ADR 203).
   */
  use(
    approvalId: string,
    accountId: string,
    clientId: string | null,
    operation: string,
    intention: ApprovalIntention,
    digest: string,
    at: Date,
  ): Promise<IResult<undefined>>;
  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>>;
  /**
   * Settles the approval with the outcome of the operation that ran on it, at `at` (ADR 119): executed, with the command's answer;
   * or failed, with the rule's name and status, and given back, to be tried again. An outcome said twice changes nothing.
   */
  settle(approvalId: string, accountId: string, outcome: ApprovalOutcome, at: Date): Promise<IResult<undefined>>;
}

/**
 * The HTTP status a refusal has over the API, as the transport answers it (a not-found 404, a not-allowed 403, a lost race 409, and
 * a rule of the context's own 422): what an approval's failure carries beside the rule's name (ADR 119).
 */
const STATUS: Record<string, number> = { NotFound: 404, NotAllowed: 403, Forbidden: 403, ConcurrencyConflict: 409 };

/**
 * The rule that refused an operation, by its name and status; null for a failure that is no rule's: a throw, which the base handler
 * turns into an `Unknown` exception.
 */
export function refusalOf(error: unknown): { name: string; status: number } | null {
  if (!Exception.isException(error) || error.type === 'Unknown') return null;
  return { name: error.type, status: STATUS[error.type] ?? 422 };
}

/**
 * Settles the approval an operation ran on with its outcome (ADR 119), once the operation ended, whoever asked for it (the reaction
 * to the grant, the assistant's call, the API): executed with the command's answer; failed with the rule that refused it, and given
 * back; given back only when the failure is no rule's, so that it stands granted and runs again.
 */
export async function settleApproval(
  approvals: ApprovalUses,
  approvalId: string,
  accountId: string,
  done: IOperation<IEvent<unknown>>,
  at: Date,
): Promise<void> {
  if (done.status === OperationStatus.SUCCESS) {
    const result = done.result?.isSuccess() ? (done.result.data ?? null) : null;
    await approvals.settle(approvalId, accountId, { status: 'executed', result }, at);
    return;
  }
  if (done.status !== OperationStatus.ERROR) return;
  const refusal = refusalOf(done.result?.isFailure() ? done.result.error : undefined);
  if (refusal) await approvals.settle(approvalId, accountId, { status: 'failed', error: refusal }, at);
  else await approvals.giveBack(approvalId, accountId);
}

/**
 * Runs a command on the person's approval (ADR 100), when it carries one: the approval is used before the command's transaction, for
 * the operation's name, its intention with the arguments it runs with, and the digest of the thing as it is now, and settled with the
 * command's outcome once it ended (ADR 119): executed with its answer, failed and given back when a rule refused it, given back alone
 * when the failure is no rule's. Without an approval, or without a caller, the command runs as it would.
 */
export async function runOnApproval<E extends CommandEvent<{ approvalId?: string }>>(
  operation: IOperation<E>,
  approvals: ApprovalUses,
  name: string,
  intention: ApprovalIntention,
  digestNow: () => Promise<string>,
  at: Date,
  run: (operation: IOperation<E>) => Promise<IOperation<E>>,
): Promise<IOperation<E>> {
  const { approvalId } = operation.event.payload;
  const accountId = operation.context.auth.subjectId;
  if (approvalId === undefined || !accountId) return run(operation);

  const used = await approvals.use(
    approvalId,
    accountId,
    operation.context.auth.clientId ?? null,
    name,
    intention,
    await digestNow(),
    at,
  );
  if (used.isFailure()) return operation.failed(used.error);

  const done = await run(operation);
  await settleApproval(approvals, approvalId, accountId, done, at);
  return done;
}
