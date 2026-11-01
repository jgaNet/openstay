import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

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
import { SqliteBookingQueries } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteBookingQueries';
import { SqliteBookingRepository } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteBookingRepository';
import { ListingsTerms } from '@Contexts/Booking/Infrastructure/Listings/ListingsTerms';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/Accounts/AccountsTravellers';
import { SqliteQuoteQueries } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteQuoteQueries';
import { SqliteQuoteRepository } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteQuoteRepository';
import { accountRoles } from '@Contexts/Accounts/module.local';
import { quoteTtlSeconds } from '@Bootstrap/Fastify/quoteTtl';
import { SqliteListingCalendarQueries } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteListingCalendarQueries';
import { SqliteListingCalendarRepository } from '@Contexts/Booking/Infrastructure/Sqlite/SqliteListingCalendarRepository';
import { listingTermsQueries, publishedListingQueries } from '@Contexts/Listings/module.local';

/** Booking reads listings through its own port, answered from Listings' read side (ADR 3, ADR 4). */
const listingTerms = new ListingsTerms(publishedListingQueries, listingTermsQueries);

/** Each listing's calendar, and the nights it reads, over the application's database (docs/adr/0002). */
const calendars = new SqliteListingCalendarRepository(applicationDatabase);
const calendarQueries = new SqliteListingCalendarQueries(applicationDatabase);

/** Who is a traveller is Accounts' fact, asked through Booking's own port (docs/adr/0005-quotes-and-the-tourist-tax.md). */
const travellers = new AccountsTravellers(accountRoles);

/** Quotes are written once, in the application's database; the quote's validity is read from the environment here. */
const quotes = new SqliteQuoteRepository(applicationDatabase);
const quoteQueries = new SqliteQuoteQueries(applicationDatabase);

/** Bookings are written once, in the application's database, in the same transaction as the nights they take. */
const bookings = new SqliteBookingRepository(applicationDatabase);
const bookingQueries = new SqliteBookingQueries(applicationDatabase);

/**
 * The Booking context, declared by the strategic session before the first feature (conventions/domain.yaml).
 * The calendar of each listing is its first aggregate; requests and bookings will take nights of it later.
 */
export const localBookingModule = new Module({
  name: 'Booking',
  commands: [
    { event: BlockNightsCommandEvent, handlers: [new BlockNightsCommandHandler(listingTerms, calendars)] },
    { event: UnblockNightsCommandEvent, handlers: [new UnblockNightsCommandHandler(listingTerms, calendars)] },
    {
      event: QuoteStayCommandEvent,
      handlers: [new QuoteStayCommandHandler(listingTerms, travellers, calendarQueries, quotes, quoteTtlSeconds())],
    },
    {
      event: BookStayCommandEvent,
      handlers: [new BookStayCommandHandler(listingTerms, travellers, quoteQueries, calendars, bookings)],
    },
  ],
  queries: [
    new SearchListingsQueryHandler(listingTerms, calendarQueries),
    new GetCalendarQueryHandler(listingTerms, calendarQueries),
    new GetQuoteQueryHandler(quoteQueries),
    new GetBookingQueryHandler(bookingQueries),
    new GetMyBookingsQueryHandler(bookingQueries),
    new GetListingBookingsQueryHandler(listingTerms, bookingQueries),
  ],
});
