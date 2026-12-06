/**
 * The hosts an administrator marked as demo accounts, as Booking keeps them from Accounts' words, as it keeps the suspended ones.
 * Booking owns the question: which listings a search marks as examples, and a quote, a hold or a booking refuses (`ExampleListing`).
 * Accounts owns the mark; this set is what `AccountMarkedAsDemo` and `AccountUnmarkedAsDemo` made of it, kept here so that Booking
 * never asks Accounts while it books.
 */
export interface IDemoHosts {
  isDemo(accountId: string): Promise<boolean>;
  /** The accounts among these ids that are demo accounts, as a set. */
  demoAmong(accountIds: string[]): Promise<Set<string>>;
  /** Keeps the account a demo account. Repeating it is nothing new. */
  mark(accountId: string): Promise<void>;
  /** Keeps the account no longer a demo account. Repeating it is nothing new. */
  unmark(accountId: string): Promise<void>;
}
