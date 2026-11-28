/**
 * The hosts the platform suspended, as Booking keeps them from Accounts' words (request 66). Booking owns the question: whose
 * listings a search leaves out and a quote, a hold or a booking refuses. Accounts owns the suspension; this set is what
 * `AccountSuspended` and `AccountReinstated` made of it, kept here so that Booking never asks Accounts while it books.
 */
export interface ISuspendedHosts {
  isSuspended(accountId: string): Promise<boolean>;
  /** The accounts among these ids that are suspended, as a set. */
  suspendedAmong(accountIds: string[]): Promise<Set<string>>;
  /** Keeps the account suspended. Repeating it is nothing new. */
  suspend(accountId: string): Promise<void>;
  /** Keeps the account no longer suspended. Repeating it is nothing new. */
  reinstate(accountId: string): Promise<void>;
}
