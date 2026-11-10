/** What a match of contact details is replaced with, whole, in the text others are shown. */
export const HIDDEN = '[hidden]';

/** An IBAN: two capital letters, two digits, then 11 to 30 capital letters or digits, with single spaces allowed between them. */
const IBAN = /[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}/g;

/** An email address: letters, digits, `.`, `_`, `%`, `+` or `-`, then `@`, then letters, digits, `.` or `-`, a dot, and two letters or more. */
export const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** A phone number: an optional `+`, then 9 digits or more, each following the previous directly or after a single space or dot. */
export const PHONE = /\+?\d(?:[ .]?\d){8,}/g;

/**
 * The text as a reader who may not see contact details is shown it: every IBAN, then every email address, then every phone number
 * in what is left, each replaced whole by `[hidden]`. Text with nothing to hide comes back as it was.
 */
export function holdBack(text: string): string {
  return text.replace(IBAN, HIDDEN).replace(EMAIL, HIDDEN).replace(PHONE, HIDDEN);
}
