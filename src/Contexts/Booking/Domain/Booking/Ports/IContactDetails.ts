/**
 * Booking's question to Accounts, in Booking's words (owned port, ADR 8): how is this party of a booking
 * reached? Asked when a booking is read, and only once it was confirmed; Booking keeps no copy.
 */
export interface IContactDetails {
  /** The account's email, or null when there is no such account. */
  emailOf(accountId: string): Promise<string | null>;
}
