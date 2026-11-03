import { HouseRules, NightPrice, StayDiscounts } from '@Contexts/Booking/Domain/Quote/Quote';
import { BookingWindowTerms } from '@Contexts/Booking/Domain/Quote/BookingWindow';
import { ArrivalDaysTerms } from '@Contexts/Booking/Domain/Quote/ArrivalDays';

/** The status a listing has when travellers can find and book it (Listings' ListingStatus.PUBLISHED). */
export const PUBLISHED_STATUS = 'published';

/** The booking mode of a listing whose bookings wait for its host's decision (Listings' BookingMode.REQUEST, ADR 8). */
export const REQUEST_MODE = 'request';

/**
 * A listing's terms as Booking reads them, whatever its state: who hosts it, its state, its stay limits and, for a
 * quote, what a stay at it costs: its capacity, its prices and fees, its tourist tax and its cancellation policy (ADR 6).
 */
export interface ListingTerms {
  id: string;
  hostId: string;
  /** The organisation the listing is in, or null (ADR 28): a member of it may decide on the listing's bookings as its host would. */
  organisationId: string | null;
  status: string;
  capacity: number;
  nightlyPrice: number;
  /** The price of each night asked for, in the order asked; none when no nights were asked (ADR 19). */
  nightPrices: NightPrice[];
  cleaningFee: number;
  cancellationPolicy: string;
  touristTax: number;
  minNights: number;
  maxNights: number;
  /** The house rules a quote freezes, as the listing states them (ADR 15). */
  houseRules: HouseRules;
  /** `instant`, or `request` (REQUEST_MODE): a booking of it waits for the host's decision (ADR 8). */
  bookingMode: string;
  /** The weekly and the monthly discount, in whole percentages, which a quote takes off a longer stay (ADR 20). */
  discounts: StayDiscounts;
  /** How soon and how far ahead a stay may start, in days: 0 and 365 until the host sets them (ADR 21). */
  bookingWindow: BookingWindowTerms;
  /** The days of the week a stay may start on and end on: a quote refuses a stay on any other day (ADR 22). */
  arrivalDays: ArrivalDaysTerms;
}

/**
 * The terms with the nights the host priced one by one in Pricing (feature 45) in place of what Listings' seasons said for them:
 * each is a season of one night, and replaces an earlier season's price for its night.
 */
export function withOwnNightPrices(listing: ListingTerms, own: NightPrice[]): ListingTerms {
  if (own.length === 0) return listing;
  const priced = new Map(own.map(night => [night.date, night.nightlyPrice]));
  return {
    ...listing,
    nightPrices: listing.nightPrices.map(night => ({
      date: night.date,
      nightlyPrice: priced.get(night.date) ?? night.nightlyPrice,
    })),
  };
}
