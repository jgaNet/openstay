import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { BookStayCommandHandler } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandHandler';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandHandler';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { QuoteStayCommandHandler } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandHandler';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { UnblockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandHandler';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { SqliteBookingQueries } from '@Contexts/Booking/Infrastructure/SqliteBookingQueries';
import { SqliteBookings } from '@Contexts/Booking/Infrastructure/SqliteBookings';
import { CalendarsOfListings } from '@Contexts/Booking/Infrastructure/CalendarsOfListings';
import { SqliteListingCalendars } from '@Contexts/Booking/Infrastructure/SqliteListingCalendars';
import { SqliteQuoteQueries } from '@Contexts/Booking/Infrastructure/SqliteQuoteQueries';
import { SqliteQuotes } from '@Contexts/Booking/Infrastructure/SqliteQuotes';

/**
 * The Booking context, wired to the database the application keeps its state in, to the terms of the listings it asks
 * Listings for (ADR 4), and to Accounts' answer on who is a traveller (ADR 6). The calendars of the listings are kept
 * here, one per listing (ADR 5); the search and the calendar's reads answer from them, and the host's commands change
 * them, and so do the bookings, which take the nights (ADR 7). A quote is given from the listing's terms as they are then, and is valid for `quoteTtlSeconds` (ADR 6).
 */
export function bookingWiring(
  database: SqliteDatabase,
  listingTerms: IListingTerms,
  travellers: ITravellers,
  quoteTtlSeconds: number,
): Module {
  if (!Number.isInteger(quoteTtlSeconds) || quoteTtlSeconds < 1) {
    throw new Error('QUOTE_TTL_SECONDS is a whole number of seconds, 1 or more');
  }

  const calendars = new SqliteListingCalendars(database);
  const quotes = new SqliteQuotes(database);
  const bookings = new SqliteBookings(database);
  const bookingQueries = new SqliteBookingQueries(database);

  return new Module({
    name: 'Booking',
    commands: [
      {
        event: BlockNightsCommandEvent,
        handlers: [new BlockNightsCommandHandler(listingTerms, calendars)],
      },
      {
        event: UnblockNightsCommandEvent,
        handlers: [new UnblockNightsCommandHandler(listingTerms, calendars)],
      },
      {
        event: QuoteStayCommandEvent,
        handlers: [new QuoteStayCommandHandler(listingTerms, travellers, calendars, quotes, quoteTtlSeconds)],
      },
      {
        event: BookStayCommandEvent,
        handlers: [new BookStayCommandHandler(listingTerms, quotes, calendars, bookings)],
      },
    ],
    queries: [
      new SearchListingsQueryHandler(listingTerms, new CalendarsOfListings(calendars)),
      new GetCalendarQueryHandler(listingTerms, calendars),
      new GetQuoteQueryHandler(new SqliteQuoteQueries(database)),
      new GetBookingQueryHandler(bookingQueries),
      new GetMyBookingsQueryHandler(bookingQueries),
      new GetListingBookingsQueryHandler(bookingQueries, listingTerms),
    ],
  });
}
