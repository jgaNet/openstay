import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import {
  BlockNightsCommandEvent,
  BlockNightsCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import { GetCalendarQueryHandler, SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries';
import { ListingsTerms } from '@Contexts/Booking/Infrastructure/Listings/ListingsTerms';
import { SqliteListingCalendarQueries } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteListingCalendarQueries';
import { SqliteListingCalendarRepository } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteListingCalendarRepository';
import { listingTermsQueries, publishedListingQueries } from '@Contexts/Listings/module.local';

/** Booking reads listings through its own port, answered from Listings' read side (ADR 3, ADR 4). */
const listingTerms = new ListingsTerms(publishedListingQueries, listingTermsQueries);

/** Each listing's calendar, and the nights it reads, over the application's database (docs/adr/0002). */
const calendars = new SqliteListingCalendarRepository(applicationDatabase);
const calendarQueries = new SqliteListingCalendarQueries(applicationDatabase);

/**
 * The Booking context, declared by the strategic session before the first feature (conventions/domain.yaml).
 * The calendar of each listing is its first aggregate; requests and bookings will take nights of it later.
 */
export const localBookingModule = new Module({
  name: 'Booking',
  commands: [
    { event: BlockNightsCommandEvent, handlers: [new BlockNightsCommandHandler(listingTerms, calendars)] },
    { event: UnblockNightsCommandEvent, handlers: [new UnblockNightsCommandHandler(listingTerms, calendars)] },
  ],
  queries: [
    new SearchListingsQueryHandler(listingTerms, calendarQueries),
    new GetCalendarQueryHandler(listingTerms, calendarQueries),
  ],
});
