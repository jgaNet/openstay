import { Module } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries';
import { ListingsTerms } from '@Contexts/Booking/Infrastructure/Listings/ListingsTerms';
import { publishedListingQueries } from '@Contexts/Listings/module.local';

/** Booking reads published listings through its own port, answered from Listings' read side (ADR 3). */
const listingTerms = new ListingsTerms(publishedListingQueries);

/**
 * The Booking context, declared by the strategic session before the first feature (conventions/domain.yaml).
 * Search is its first query; the calendar and the bookings bring the rest.
 */
export const localBookingModule = new Module({
  name: 'Booking',
  queries: [new SearchListingsQueryHandler(listingTerms)],
});
