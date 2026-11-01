/**
 * The contact details of an account, asked through a port Booking owns. Booking shows a party the other's email only once
 * the stay is confirmed, and keeps no copy of it: it is read when the booking is read (docs/adr/0009-the-booking-history-and-contact-details.md).
 */
export interface IContactDetails {
  /** The email of the account with this id, or undefined when there is none. */
  emailOf(accountId: string): Promise<string | undefined>;
}
