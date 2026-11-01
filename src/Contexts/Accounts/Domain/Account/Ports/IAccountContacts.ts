/**
 * What another context reads of an account's contact details: a read-model port, answered from committed rows. The asking
 * context owns its own port and adapts this one (docs/adr/0009-the-booking-history-and-contact-details.md).
 */
export interface IAccountContacts {
  /** The email of the account with this id, or undefined when there is none. */
  emailOf(accountId: string): Promise<string | undefined>;
}
