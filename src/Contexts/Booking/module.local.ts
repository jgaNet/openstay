import { Module } from '@Architecture/Application';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { OpenCalendars } from '@Contexts/Booking/Infrastructure/OpenCalendars';

/**
 * The Booking context, wired to the terms of the listings it asks Listings for (ADR 4). The composition root gives
 * the adapter over Listings' read model; this file names the search and what it is answered by.
 */
export function bookingWiring(listingTerms: IListingTerms): Module {
  return new Module({
    name: 'Booking',
    queries: [new SearchListingsQueryHandler(listingTerms, new OpenCalendars())],
  });
}
