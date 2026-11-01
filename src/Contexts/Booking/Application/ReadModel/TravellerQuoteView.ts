/**
 * A quote a traveller was given, as their list shows it: the stay, its guests and its total, when it stops being valid, and
 * whether it is still valid now (not past its `validUntil`), booked or not.
 */
export interface TravellerQuoteView {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
}
