import { IResult } from '@Architecture/Domain';

/**
 * The person's approval of an engaging operation (ADR 100), asked of Accounts through a port Booking owns: used once, before the
 * operation's transaction begins (that one holds the write turn, as for a promotion code's use, ADR 47), for the operation's name
 * and the intention's digest as Booking computes it now; given back when the operation is then refused, so that a refused
 * booking spends nothing. A refusal is one of Booking's own: ApprovalNotFound, ApprovalNotGranted, ApprovalExpired,
 * ApprovalAlreadyUsed, ApprovalMismatch.
 */
export interface IApprovals {
  use(approvalId: string, accountId: string, operation: string, digest: string, at: Date): Promise<IResult<undefined>>;
  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>>;
}
