/**
 * The contact details of an account, as Booking needs them: the email its owner signed up with, which the two parties of a
 * confirmed booking see of each other (ADR 10). Accounts owns them; Booking asks in its own words, through this port it owns, and
 * an adapter answers it from Accounts' read port. Booking keeps no copy: the email is read when a booking is read.
 */
export interface IContactDetails {
  /** The email of the account with this id, or null when no account has it. */
  emailOf(accountId: string): Promise<string | null>;
}
