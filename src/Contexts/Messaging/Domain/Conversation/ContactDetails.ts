import { ValueObject } from '@Architecture/Domain';

/** What replaces a contact detail for someone who may not see it. */
export const HIDDEN = '[hidden]';

const IBAN = /[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /\+?\d(?:[ .]?\d){8,}/g;

/**
 * The contact details a text holds: IBANs, email addresses and phone numbers. Until a stay of the traveller at the listing is paid,
 * they are held back from everyone but the sender (feature 53). The text is never changed; `held back` is only what others are shown.
 */
export class ContactDetails extends ValueObject<string> {
  static in(text: string): ContactDetails {
    return new ContactDetails(text);
  }

  /** The text with each IBAN, then each email address, then each phone number of what is left, replaced whole by `[hidden]`. */
  heldBack(): string {
    return this.value.replace(IBAN, HIDDEN).replace(EMAIL, HIDDEN).replace(PHONE, HIDDEN);
  }

  protected equalsValue(a: string, b: string): boolean {
    return a === b;
  }
}
