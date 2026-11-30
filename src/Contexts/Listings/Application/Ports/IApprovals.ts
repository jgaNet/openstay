import { IResult } from '@Architecture/Domain';

/**
 * The person's approval of an engaging operation (ADR 100), asked of Accounts through a port Listings owns: used once, before the
 * operation's transaction begins (that one holds the write turn, ADR 47), for the operation's name and the listing's digest as
 * Listings computes it now; given back when the operation is then refused. A refusal is one of Listings' own: ApprovalNotFound,
 * ApprovalNotGranted, ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export interface IApprovals {
  use(approvalId: string, accountId: string, operation: string, digest: string, at: Date): Promise<IResult<undefined>>;
  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>>;
}
