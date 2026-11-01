import { Module } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { listingQueries } from '@Contexts/Listings/module.local';

import {
  BlockNightsCommandEvent,
  BlockNightsCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import { GetCalendarQueryHandler, SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries';
import { ListingsListingTerms } from '@Contexts/Booking/Infrastructure/ListingsListingTerms';
import { SqliteCalendars } from '@Contexts/Booking/Infrastructure/SqliteCalendars';
import { SqliteListingCalendarRepository } from '@Contexts/Booking/Infrastructure/SqliteListingCalendarRepository';

// The calendars are kept in the application's SQLite file (ADR 2); what a listing is and offers,
// Listings says (ADR 4).
const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
const terms = new ListingsListingTerms(listingQueries);
const calendars = new SqliteCalendars(database);
const listingCalendars = new SqliteListingCalendarRepository(database);

export const localBookingModule = new Module({
  name: 'Booking',
  commands: [
    { event: BlockNightsCommandEvent, handlers: [new BlockNightsCommandHandler(listingCalendars, terms)] },
    { event: UnblockNightsCommandEvent, handlers: [new UnblockNightsCommandHandler(listingCalendars, terms)] },
  ],
  queries: [new SearchListingsQueryHandler(terms, calendars), new GetCalendarQueryHandler(terms, calendars)],
});
