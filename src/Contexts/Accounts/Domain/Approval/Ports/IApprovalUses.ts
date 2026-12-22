import { IResult } from '@Architecture/Domain';

/**
 * What an operation's outcome says of the approval it ran on (ADR 119): executed, with the command's answer (a JSON value, null when
 * it answered nothing); or failed, with the name of the rule that refused it and the HTTP status the same refusal has over the API.
 */
export type ApprovalOutcome =
  { status: 'executed'; result: unknown } | { status: 'failed'; error: { name: string; status: number } };

/** What an operation runs on: the intention's id, and the arguments beside it, by name (ADR 119). */
export interface ApprovalIntention {
  id: string;
  arguments: Record<string, unknown>;
}

/**
 * Uses an approval, gives it back and settles it, for the context whose operation runs on it, which asks through its own port
 * (ADR 100, ADR 119). Each call runs in a transaction of Accounts' own, begun before or after the operation's: that one holds the
 * write turn and cannot be joined (ADR 47). A refusal — no such approval of that account, not granted yet, refused, expired, used
 * already, or bound to another operation or digest — is a failed Result carrying the aggregate's exception; the asking context
 * names it in its own words.
 */
export interface IApprovalUses {
  /**
   * Uses an approval for `operation` on `intention` — its id and the arguments the operation runs with beside it, by the names the
   * approval carries them under — and the digest of the thing as it is now. `clientId` is the client the operation runs for (the
   * caller's, null when the person calls themselves): a client uses only an approval it asked for (ADR 203).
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
  /** Gives an approval back when the operation it was used for failed with no rule's refusal: it may be used once more. */
  giveBack(approvalId: string, accountId: string): Promise<IResult<undefined>>;
  /**
   * Settles an approval with its operation's outcome, at `at` (ADR 119): executed, or failed and given back. An outcome said twice
   * is refused (ApprovalAlreadyUsed) or changes nothing (a failure said of an approval already failed).
   */
  settle(approvalId: string, accountId: string, outcome: ApprovalOutcome, at: Date): Promise<IResult<undefined>>;
}
