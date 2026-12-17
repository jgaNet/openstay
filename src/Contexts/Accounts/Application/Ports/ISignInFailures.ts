/**
 * The failed sign-ins of each email, counted against guessing (ADR 155, ADR 159): the instants of the failures still counted. Kept
 * where every instance reads the same and a restart forgets nothing, and written at once, outside any transaction a refusal rolls
 * back. `key` is the email as the sign-in counts it (trimmed, lower case); the instants are the application's clock's.
 */
export interface ISignInFailures {
  /** The failures of `key` after `since` and not after `now`, the oldest first. */
  of(key: string, since: Date, now: Date): Promise<Date[]>;
  /** Counts a failure of `key` at `at`, and forgets those not after `since`; keeps the last `keep` at most. */
  add(key: string, at: Date, since: Date, keep: number): Promise<void>;
  /** Forgets every failure of `key`: it signed in. */
  forget(key: string): Promise<void>;
}
