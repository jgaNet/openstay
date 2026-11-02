import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';

/** A quote as a screen reads it. The traveller it was given to is kept to decide who may read it, never shown. */
export interface QuoteView {
  id: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  validUntil: string;
  /** The promotion code whose discount the quote took, in capitals, or null. */
  code: string | null;
}
