import { ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NightPrice, QuoteTerms } from '@Contexts/Booking/Domain/Quote/Quote';

/** The status a listing carries when it can be found and booked, as Listings states it. */
const PUBLISHED = 'published';

/**
 * The terms a stay is priced and refused with, from the listing as it stands now and the price of each night of the
 * stay. A quote and a change of dates read the same terms, so a stay is refused and priced the same way for both.
 */
export function termsOfStay(listing: ListingTerms, nightlyPrices: NightPrice[]): QuoteTerms {
  return {
    published: listing.status === PUBLISHED,
    capacity: listing.capacity,
    nightlyPrices,
    cleaningFee: listing.cleaningFee,
    touristTax: listing.touristTax,
    cancellationPolicy: listing.cancellationPolicy,
    minNights: listing.minNights,
    maxNights: listing.maxNights,
    houseRules: listing.houseRules,
    discounts: listing.discounts,
    bookingWindow: listing.bookingWindow,
    arrivalDays: listing.arrivalDays,
  };
}
