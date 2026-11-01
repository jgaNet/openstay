/** The status a listing has when travellers can find and book it (Listings' ListingStatus.PUBLISHED). */
export const PUBLISHED_STATUS = 'published';

/**
 * A listing's terms as Booking reads them, whatever its state: who hosts it, its state, its stay limits and, for a
 * quote, what a stay at it costs: its capacity, its prices and fees, its tourist tax and its cancellation policy (ADR 6).
 */
export interface ListingTerms {
  id: string;
  hostId: string;
  status: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  touristTax: number;
  minNights: number;
  maxNights: number;
}
