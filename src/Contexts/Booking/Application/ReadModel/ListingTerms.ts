/** The status a listing has when travellers can find and book it (Listings' ListingStatus.PUBLISHED). */
export const PUBLISHED_STATUS = 'published';

/** A listing's terms as Booking reads them, whatever its state: who hosts it, its state and its stay limits. */
export interface ListingTerms {
  id: string;
  hostId: string;
  status: string;
  minNights: number;
  maxNights: number;
}
