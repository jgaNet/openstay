/**
 * Where an approval stands (ADR 119): asked and waiting for the person (`pending`), granted and waiting for its operation or running
 * it (`granted`), its operation done (`executed`), its operation refused by a rule and given back to be tried again (`failed`), said
 * no to by the person (`refused`), or past its expiry (`expired`).
 */
export type ApprovalStatus = 'pending' | 'granted' | 'executed' | 'failed' | 'refused' | 'expired';

/** The rule that refused the operation an approval was granted for: its name, and the HTTP status the same refusal has over the API. */
export interface ApprovalError {
  name: string;
  status: number;
}

/**
 * An approval as the person reads it on their page, and as an agent is answered it: which operation, on which intention, bound by
 * which digest, with which arguments, asked by which client; where it stands, the time of each step, the operation's result when it
 * ran and the rule's name when one refused it.
 */
export interface ApprovalView {
  id: string;
  operation: string;
  intentionId: string;
  digest: string;
  /** The operation's arguments beside the intention (an amount, dates, a note), as the asker gave them (ADR 119); `{}` when none. */
  arguments: Record<string, unknown>;
  /** The client that asked, acting for the account (ADR 104), or null when the person asked themselves. */
  client: { id: string; name: string | null } | null;
  status: ApprovalStatus;
  requestedAt: string;
  grantedAt: string | null;
  executedAt: string | null;
  failedAt: string | null;
  refusedAt: string | null;
  expiresAt: string;
  /** What the operation answered when it ran, as JSON; null until it ran, or when it answered nothing. */
  result: unknown;
  /** The rule that refused the operation, while the approval stands failed; null otherwise. */
  error: ApprovalError | null;
  /**
   * Whether the operation is running on the approval right now: granted, used, and not settled yet. The transport waits on it
   * before it answers a call made with the approval (ADR 119); the API's answer does not carry it.
   */
  executing: boolean;
}
