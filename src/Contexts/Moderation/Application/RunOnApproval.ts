import { IOperation, OperationStatus } from '@Architecture/Application';
import { CommandEvent } from '@Architecture/Domain';

import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';

/**
 * Runs a command on the person's approval (ADR 100), when it carries one: the approval is used before the command's transaction, for
 * the operation's name and the digest of the thing as it is now, and given back when the command is then refused. Without an
 * approval, or without a caller, the command runs as it would.
 */
export async function runOnApproval<E extends CommandEvent<{ approvalId?: string }>>(
  operation: IOperation<E>,
  approvals: IApprovals,
  name: string,
  digestNow: () => Promise<string>,
  at: Date,
  run: (operation: IOperation<E>) => Promise<IOperation<E>>,
): Promise<IOperation<E>> {
  const { approvalId } = operation.event.payload;
  const accountId = operation.context.auth.subjectId;
  if (approvalId === undefined || !accountId) return run(operation);

  const used = await approvals.use(approvalId, accountId, name, await digestNow(), at);
  if (used.isFailure()) return operation.failed(used.error);

  const done = await run(operation);
  if (done.status === OperationStatus.ERROR) await approvals.giveBack(approvalId, accountId);
  return done;
}
