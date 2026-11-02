import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';
import { NightlyPriceView } from '@Contexts/Booking/Application/ReadModel/NightlyPriceView';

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
  /** The price of each night of the stay, in date order, before any discount: they add up to the Nights line. */
  nightlyPrices: NightlyPriceView[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  validUntil: string;
  /** The promotion code whose discount the quote took, in capitals, or null. */
  code: string | null;
}
