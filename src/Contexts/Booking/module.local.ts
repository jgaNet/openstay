import { Module } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { accountQueries } from '@Contexts/Accounts/module.local';
import { listingQueries } from '@Contexts/Listings/module.local';

import {
  BlockNightsCommandEvent,
  BlockNightsCommandHandler,
  BookStayCommandEvent,
  BookStayCommandHandler,
  QuoteStayCommandEvent,
  QuoteStayCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import {
  GetBookingQueryHandler,
  GetCalendarQueryHandler,
  GetListingBookingsQueryHandler,
  GetMyBookingsQueryHandler,
  GetQuoteQueryHandler,
  SearchListingsQueryHandler,
} from '@Contexts/Booking/Application/Queries';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/AccountsTravellers';
import { SqliteBookingQueries } from '@Contexts/Booking/Infrastructure/SqliteBookingQueries';
import { SqliteBookingRepository } from '@Contexts/Booking/Infrastructure/SqliteBookingRepository';
import { ListingsListingTerms } from '@Contexts/Booking/Infrastructure/ListingsListingTerms';
import { SqliteCalendars } from '@Contexts/Booking/Infrastructure/SqliteCalendars';
import { SqliteListingCalendarRepository } from '@Contexts/Booking/Infrastructure/SqliteListingCalendarRepository';
import { SqliteQuoteQueries } from '@Contexts/Booking/Infrastructure/SqliteQuoteQueries';
import { SqliteQuoteRepository } from '@Contexts/Booking/Infrastructure/SqliteQuoteRepository';

// The calendars are kept in the application's SQLite file (ADR 2); what a listing is and offers,
// Listings says (ADR 4); who is a traveller, Accounts says (ADR 5).
const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
const terms = new ListingsListingTerms(listingQueries);
const calendars = new SqliteCalendars(database);
const listingCalendars = new SqliteListingCalendarRepository(database);
const travellers = new AccountsTravellers(accountQueries);
const quotes = new SqliteQuoteRepository(database);
const quoteQueries = new SqliteQuoteQueries(database);
const bookings = new SqliteBookingRepository(database);
const bookingQueries = new SqliteBookingQueries(database);
// How long a quote is valid, in seconds (storm quote): QUOTE_TTL_SECONDS, 1800 when it is not set.
const quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS) > 0 ? Number(process.env.QUOTE_TTL_SECONDS) : 1800;

export const localBookingModule = new Module({
  name: 'Booking',
  commands: [
    { event: BlockNightsCommandEvent, handlers: [new BlockNightsCommandHandler(listingCalendars, terms)] },
    { event: UnblockNightsCommandEvent, handlers: [new UnblockNightsCommandHandler(listingCalendars, terms)] },
    {
      event: QuoteStayCommandEvent,
      handlers: [new QuoteStayCommandHandler(quotes, travellers, terms, calendars, quoteTtlSeconds)],
    },
    {
      event: BookStayCommandEvent,
      handlers: [new BookStayCommandHandler(bookings, quotes, listingCalendars, terms)],
    },
  ],
  queries: [
    new SearchListingsQueryHandler(terms, calendars),
    new GetCalendarQueryHandler(terms, calendars),
    new GetQuoteQueryHandler(quoteQueries),
    new GetBookingQueryHandler(bookingQueries),
    new GetMyBookingsQueryHandler(bookingQueries),
    new GetListingBookingsQueryHandler(bookingQueries, terms),
  ],
});
