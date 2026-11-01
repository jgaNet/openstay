/**
 * The house rules of a listing as a quote and a booking keep them: plain values, copied when the quote is given and
 * copied again into the booking, so what a traveller accepted stays as it was whatever the listing says afterwards.
 * `checkInFrom` and `checkOutBefore` are times of day, `HH:MM`.
 */
export interface HouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}
