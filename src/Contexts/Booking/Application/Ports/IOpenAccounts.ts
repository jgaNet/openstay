/**
 * Whether the accounts a stay is booked for, its traveller and its host, are open: Accounts' business, and the one fact a booking
 * needs about them so that no stay is made for an account that closed (ADR 52, ADR 224). Booking owns the question; the answer
 * comes from an adapter over Accounts' read model, read under each account's lock so that a booking and the account's closing
 * never pass each other (I12, ADR 217): the one that comes second reads what the first made.
 */
export interface IOpenAccounts {
  /** Whether every one of these accounts is open: neither closed nor unknown. */
  areOpen(accountIds: string[]): Promise<boolean>;
}
