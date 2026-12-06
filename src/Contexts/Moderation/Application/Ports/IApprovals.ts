import { IResult } from '@Architecture/Domain';

/**
 * An administrator's approval of a decision on a report (ADR 100, ADR 117), asked of Accounts through a port Moderation owns: used
 * once, before the decision's transaction begins, for the operation's name and the report's digest as Moderation computes it now;
 * given back when the decision is then refused. A refusal is one of Moderation's own: ApprovalNotFound, ApprovalNotGranted,
 * ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export interface IApprovals {
  use(approvalId: string, accountId: string, operation: string, digest: string, at: Date): Promise<IResult<undefined>>;
  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>>;
}
