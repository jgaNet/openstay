import { ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { StayPriceAsk } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { NightPrice, QuoteLine, QuoteTerms } from '@Contexts/Booking/Domain/Quote/Quote';

/** The status a listing carries when it can be found and booked, as Listings states it. */
const PUBLISHED = 'published';

/**
 * The terms a stay is priced and refused with, from the listing as it stands now, the price of each night of the stay and
 * the lines Pricing adds for it (its discount and its extra guests). A quote and a change of dates read the same terms, so a
 * stay is refused and priced the same way for both.
 */
export function termsOfStay(
  listing: ListingTerms,
  nightlyPrices: NightPrice[],
  extraLines: QuoteLine[] = [],
  promotionCode: string | null = null,
): QuoteTerms {
  return {
    published: listing.status === PUBLISHED,
    capacity: listing.capacity,
    nightlyPrices,
    extraLines,
    cleaningFee: listing.cleaningFee,
    touristTax: listing.touristTax,
    cancellationPolicy: listing.cancellationPolicy,
    minNights: listing.minNights,
    maxNights: listing.maxNights,
    houseRules: listing.houseRules,
    bookingWindow: listing.bookingWindow,
    arrivalDays: listing.arrivalDays,
    promotionCode,
  };
}

/**
 * What Pricing is asked for a stay of this listing: its guests, nights and check-in, the day it is asked for, the nights'
 * amount before any discount, and the discounts the listing states now.
 */
export function stayPriceAsk({
  listing,
  guests,
  stay,
  nightlyPrices,
  at,
}: {
  listing: ListingTerms;
  guests: number;
  stay: NightRange;
  nightlyPrices: NightPrice[];
  at: Date;
}): StayPriceAsk {
  return {
    guests,
    nights: stay.nights.length,
    checkIn: stay.from,
    today: at.toISOString().slice(0, 10),
    nightsAmount: nightlyPrices.reduce((total, price) => total + price.nightlyPrice, 0),
    discounts: listing.discounts,
  };
}
