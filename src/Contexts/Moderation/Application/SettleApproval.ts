import { IOperation, OperationStatus } from '@Architecture/Application';
import { Exception, IEvent } from '@Architecture/Domain';

import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';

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
  approvals: IApprovals,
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
