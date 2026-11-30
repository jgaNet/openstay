import { IResult } from '@Architecture/Domain';

/**
 * Uses an approval and gives it back, for the context whose operation runs on it, which asks through its own port (ADR 100). Each
 * call runs in a transaction of Accounts' own, begun before the operation's: that one holds the write turn and cannot be joined
 * (ADR 47). A refusal — no such approval of that account, not granted yet, expired, used already, or bound to another operation or
 * digest — is a failed Result carrying the aggregate's exception; the asking context names it in its own words.
 */
export interface IApprovalUses {
  use(approvalId: string, accountId: string, operation: string, digest: string, at: Date): Promise<IResult<undefined>>;
  /** Gives an approval back when the operation it was used for was refused after all: it may be used once more. */
  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>>;
}
