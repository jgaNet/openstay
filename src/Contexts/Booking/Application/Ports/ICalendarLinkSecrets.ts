/**
 * The secret address a listing's calendar is read at, made by whatever draws randomness (feature 95). Its answer is a
 * plain value: the calendar validates it, and it is never derived from the listing, so it tells nobody which listing it is.
 */
export interface ICalendarLinkSecrets {
  /** A new secret address: at least 32 letters and digits, and different on every call. */
  generate(): string;
}
