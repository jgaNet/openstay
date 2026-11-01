import { ExecutionContext, Module } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { accountQueries } from '@Contexts/Accounts/module.local';
import { listingQueries } from '@Contexts/Listings/module.local';

import {
  AcceptBookingRequestCommandEvent,
  AcceptBookingRequestCommandHandler,
  BlockNightsCommandEvent,
  BlockNightsCommandHandler,
  BookStayCommandEvent,
  BookStayCommandHandler,
  CancelBookingCommandEvent,
  CancelBookingCommandHandler,
  DeclineBookingRequestCommandEvent,
  DeclineBookingRequestCommandHandler,
  ExpireBookingRequestCommandEvent,
  ExpireBookingRequestCommandHandler,
  QuoteStayCommandEvent,
  QuoteStayCommandHandler,
  UnblockNightsCommandEvent,
  UnblockNightsCommandHandler,
} from '@Contexts/Booking/Application/Commands';
import { BookingConfirmedHandler, BookingRequestedHandler } from '@Contexts/Booking/Application/Events';
import { BookingConfirmedEvent, BookingRequestedEvent } from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import {
  GetBookingHistoryQueryHandler,
  GetBookingQueryHandler,
  GetCalendarQueryHandler,
  GetListingBookingsQueryHandler,
  GetMyBookingsQueryHandler,
  GetQuoteQueryHandler,
  SearchListingsQueryHandler,
} from '@Contexts/Booking/Application/Queries';
import { AccountsContactDetails } from '@Contexts/Booking/Infrastructure/AccountsContactDetails';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/AccountsTravellers';
import { SqliteBookingQueries } from '@Contexts/Booking/Infrastructure/SqliteBookingQueries';
import { SqliteBookingRepository } from '@Contexts/Booking/Infrastructure/SqliteBookingRepository';
import { ListingsListingTerms } from '@Contexts/Booking/Infrastructure/ListingsListingTerms';
import { SqliteCalendars } from '@Contexts/Booking/Infrastructure/SqliteCalendars';
import { SqliteListingCalendarRepository } from '@Contexts/Booking/Infrastructure/SqliteListingCalendarRepository';
import { SqliteQuoteQueries } from '@Contexts/Booking/Infrastructure/SqliteQuoteQueries';
import { SqliteQuoteRepository } from '@Contexts/Booking/Infrastructure/SqliteQuoteRepository';

// The calendars are kept in the application's SQLite file (ADR 2); what a listing is and offers,
// Listings says (ADR 4); who is a traveller (ADR 5) and how a party is reached (ADR 8), Accounts says.
const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
const terms = new ListingsListingTerms(listingQueries);
const calendars = new SqliteCalendars(database);
const listingCalendars = new SqliteListingCalendarRepository(database);
const travellers = new AccountsTravellers(accountQueries);
const contacts = new AccountsContactDetails(accountQueries);
const quotes = new SqliteQuoteRepository(database);
const quoteQueries = new SqliteQuoteQueries(database);
const bookings = new SqliteBookingRepository(database);
const bookingQueries = new SqliteBookingQueries(database);
// How long a host has to decide a request, in seconds (storm request-to-book):
// BOOKING_REQUEST_TTL_SECONDS, 86400 when it is not set.
const requestTtlSeconds =
  Number(process.env.BOOKING_REQUEST_TTL_SECONDS) > 0 ? Number(process.env.BOOKING_REQUEST_TTL_SECONDS) : 86400;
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
      handlers: [new BookStayCommandHandler(bookings, quotes, listingCalendars, terms, requestTtlSeconds)],
    },
    {
      event: AcceptBookingRequestCommandEvent,
      handlers: [new AcceptBookingRequestCommandHandler(bookings, listingCalendars)],
    },
    {
      event: DeclineBookingRequestCommandEvent,
      handlers: [new DeclineBookingRequestCommandHandler(bookings, listingCalendars)],
    },
    {
      event: CancelBookingCommandEvent,
      handlers: [new CancelBookingCommandHandler(bookings, listingCalendars)],
    },
    {
      event: ExpireBookingRequestCommandEvent,
      handlers: [new ExpireBookingRequestCommandHandler(bookings, listingCalendars)],
    },
  ],
  // A new booking and a new request are told to other contexts in Booking's public words (ADR 9); an
  // accepted request is not: its host already knows of it.
  domainEvents: [
    { event: BookingConfirmedEvent, handlers: [new BookingConfirmedHandler()] },
    { event: BookingRequestedEvent, handlers: [new BookingRequestedHandler()] },
  ],
  queries: [
    new SearchListingsQueryHandler(terms, calendars),
    new GetCalendarQueryHandler(terms, calendars),
    new GetQuoteQueryHandler(quoteQueries),
    new GetBookingQueryHandler(bookingQueries, contacts),
    new GetBookingHistoryQueryHandler(bookingQueries),
    new GetMyBookingsQueryHandler(bookingQueries),
    new GetListingBookingsQueryHandler(bookingQueries, terms),
  ],
});

/**
 * The sweep (storm hot spot): every request whose time has passed and that is still written as waiting
 * is expired by nobody, one command each, in a transaction of its own. The composition root runs it on
 * a schedule, in a context with no caller; a request read before the sweep already reads as expired.
 */
export async function sweepExpiredBookingRequests(context: ExecutionContext, now: Date = new Date()): Promise<void> {
  for (const request of await bookings.requestsExpiredAt(now)) {
    context.eventBus.publish(ExpireBookingRequestCommandEvent.set({ bookingId: request._id.value }), context);
  }
}
