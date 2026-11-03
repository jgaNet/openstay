import { HouseRules, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/** A quote as its traveller reads it: its stay, its lines, its total, its policy and when it stops being valid. */
export interface QuoteReadModel {
  id: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  validUntil: string;
  /** The promotion code the quote applied, in capitals, or null when its discount is not the code's (feature 43). */
  code: string | null;
}
