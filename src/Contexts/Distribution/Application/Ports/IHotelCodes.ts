/**
 * The hotel codes Akoste gives a connection (ADR 162), made by whatever draws randomness. A code is the secret the host enters in the
 * channel manager for their property, and that the channel manager sends back with each update: it is never derived from the
 * establishment or the property, so that nobody can tell or choose another's.
 */
export interface IHotelCodes {
  /** A new code: 32 to 100 lowercase letters and digits, different on every call. */
  generate(): string;
}
