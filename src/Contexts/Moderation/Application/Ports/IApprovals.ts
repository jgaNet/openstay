import { IResult } from '@Architecture/Domain';

/**
 * An administrator's approval of a decision on a report (ADR 100, ADR 117), asked of Accounts through a port Moderation owns: used
 * once, before the decision's transaction begins, for the operation's name and the report's digest as Moderation computes it now;
 * given back when the decision is then refused. A refusal is one of Moderation's own: ApprovalNotFound, ApprovalNotGranted,
 * ApprovalExpired, ApprovalAlreadyUsed, ApprovalMismatch.
 */
export interface IApprovals {
  /**
   * Uses the approval for `operation` on `intention`: its id, and the arguments the operation runs with beside it, by the names the
   * approval carries them under (ADR 119); an argument other than the one the person read is a mismatch.
   */
  use(
    approvalId: string,
    accountId: string,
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

/** What an operation's outcome says of the approval it ran on (ADR 119), in Moderation' words. */
export type ApprovalOutcome =
  { status: 'executed'; result: unknown } | { status: 'failed'; error: { name: string; status: number } };

/** What an operation runs on, in Moderation's words: the intention's id, and the arguments beside it, by name (ADR 119). */
export interface ApprovalIntention {
  id: string;
  arguments: Record<string, unknown>;
}
