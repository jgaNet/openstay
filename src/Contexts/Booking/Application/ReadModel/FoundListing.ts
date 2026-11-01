import { BookingWindowTerms } from '@Contexts/Booking/Domain/Quote/BookingWindow';

/**
 * A listing a search found, as a traveller reads it: its terms and its state. The stay limits are what the search
 * keeps listings by; the search's answer shows only the fields above.
 */
export interface FoundListing {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
  minNights: number;
  maxNights: number;
  /** The notice and the advance of its stays: a search for dates keeps the listing only when the check-in is inside it (ADR 21). */
  bookingWindow: BookingWindowTerms;
}
