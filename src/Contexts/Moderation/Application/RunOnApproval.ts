import { IOperation } from '@Architecture/Application';
import { CommandEvent } from '@Architecture/Domain';

import { ApprovalIntention, IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';
import { settleApproval } from '@Contexts/Moderation/Application/SettleApproval';

/**
 * Runs a command on the person's approval (ADR 100), when it carries one: the approval is used before the command's transaction, for
 * the operation's name, its intention with the arguments it runs with, and the digest of the thing as it is now, and settled with the command's outcome once it ended (ADR 119):
 * executed with its answer, failed and given back when a rule refused it, given back alone when the failure is no rule's. Without an
 * approval, or without a caller, the command runs as it would.
 */
export async function runOnApproval<E extends CommandEvent<{ approvalId?: string }>>(
  operation: IOperation<E>,
  approvals: IApprovals,
  name: string,
  intention: ApprovalIntention,
  digestNow: () => Promise<string>,
  at: Date,
  run: (operation: IOperation<E>) => Promise<IOperation<E>>,
): Promise<IOperation<E>> {
  const { approvalId } = operation.event.payload;
  const accountId = operation.context.auth.subjectId;
  if (approvalId === undefined || !accountId) return run(operation);

  const used = await approvals.use(approvalId, accountId, name, intention, await digestNow(), at);
  if (used.isFailure()) return operation.failed(used.error);

  const done = await run(operation);
  await settleApproval(approvals, approvalId, accountId, done, at);
  return done;
}
