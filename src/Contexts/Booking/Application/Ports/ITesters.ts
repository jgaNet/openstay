/**
 * The test accounts (ADR 212), as Booking keeps them from Accounts' words, as it keeps the demo hosts. Booking owns the question:
 * a test account's listings are found, read, quoted, held and booked by test accounts only, and a test account books nothing else.
 * Accounts owns the mark; this set is what `AccountMarkedAsTester` and `AccountUnmarkedAsTester` made of it, kept here so that Booking
 * answers a search without asking another context.
 */
export interface ITesters {
  isTester(accountId: string): Promise<boolean>;
  /** The accounts among these ids that are test accounts, as a set. */
  testersAmong(accountIds: string[]): Promise<Set<string>>;
  /** Keeps the account a test account. Repeating it is nothing new. */
  mark(accountId: string): Promise<void>;
  /** Keeps the account no longer a test account. Repeating it is nothing new. */
  unmark(accountId: string): Promise<void>;
}
