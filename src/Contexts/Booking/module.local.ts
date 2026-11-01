import { Module } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { ListingsAsTerms } from '@Contexts/Booking/Infrastructure/ListingsAsTerms';
import { NothingBlocked } from '@Contexts/Booking/Infrastructure/NothingBlocked';
import { publishedListings } from '@Contexts/Listings/module.local';

const listingTerms = new ListingsAsTerms(publishedListings);
const calendars = new NothingBlocked();

/**
 * The Booking context: the search, which asks Listings for the published listings through a port it owns
 * (ListingTerms, ADR 4) and keeps those its calendars allow.
 */
export const localBookingModule = new Module({
  name: 'Booking',
  queries: [new SearchListingsQueryHandler(listingTerms, calendars)],
});
