/**
 * The contact details of an account, asked of Accounts through this port, which Booking owns. Booking shows a party the
 * other party's email once a stay is confirmed, and keeps no copy of it: it reads the email when the booking is read.
 *
 * `emailOf` answers the email of the account with that id, or null when there is no such account.
 */
export interface IContactDetails {
  emailOf(accountId: string): Promise<string | null>;
}
