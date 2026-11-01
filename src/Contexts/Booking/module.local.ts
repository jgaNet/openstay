import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { accountRoles } from '@Contexts/Accounts/module.local';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandHandler';
import { BookStayCommandEvent } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandEvent';
import { BookStayCommandHandler } from '@Contexts/Booking/Application/Commands/BookStay/BookStayCommandHandler';
import { QuoteStayCommandEvent } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandEvent';
import { QuoteStayCommandHandler } from '@Contexts/Booking/Application/Commands/QuoteStay/QuoteStayCommandHandler';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { UnblockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandHandler';
import { GetBookingQueryHandler } from '@Contexts/Booking/Application/Queries/GetBooking/GetBookingQueryHandler';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetListingBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingBookings/GetListingBookingsQueryHandler';
import { GetMyBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyBookings/GetMyBookingsQueryHandler';
import { GetQuoteQueryHandler } from '@Contexts/Booking/Application/Queries/GetQuote/GetQuoteQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { AccountsTravellers } from '@Contexts/Booking/Infrastructure/AccountsTravellers';
import { ListingsAsTerms } from '@Contexts/Booking/Infrastructure/ListingsAsTerms';
import { SqliteBookings } from '@Contexts/Booking/Infrastructure/SqliteBookings';
import { SqliteCalendars } from '@Contexts/Booking/Infrastructure/SqliteCalendars';
import { SqliteQuotes } from '@Contexts/Booking/Infrastructure/SqliteQuotes';
import { publishedListings, termsOfListings } from '@Contexts/Listings/module.local';

const listingTerms = new ListingsAsTerms(publishedListings, termsOfListings);
const calendars = new SqliteCalendars(SqliteDatabase.shared);
const quotes = new SqliteQuotes(SqliteDatabase.shared);
const bookings = new SqliteBookings(SqliteDatabase.shared);
const travellers = new AccountsTravellers(accountRoles);

/**
 * The Booking context: the search, which asks Listings for the published listings through a port it owns (ListingTerms,
 * ADR 4) and keeps those its calendars allow; the calendar of each listing, which its host blocks and frees (ADR 5); the
 * quotes, which a traveller asks for and reads, asking Accounts whether the caller is a traveller through a port it owns
 * (Travellers, ADR 6); and the bookings, which a traveller books from a quote, the calendar taking its nights in the same
 * transaction (ADR 7).
 *
 * The validity of a quote is a fact of the deployment, so the module is made by the composition root, which reads
 * `QUOTE_TTL_SECONDS` and gives it here.
 */
export function createBookingModule({ quoteTtlSeconds }: { quoteTtlSeconds: number }): Module {
  return new Module({
    name: 'Booking',
    commands: [
      { event: BlockNightsCommandEvent, handlers: [new BlockNightsCommandHandler(listingTerms, calendars)] },
      { event: UnblockNightsCommandEvent, handlers: [new UnblockNightsCommandHandler(listingTerms, calendars)] },
      {
        event: QuoteStayCommandEvent,
        handlers: [new QuoteStayCommandHandler(listingTerms, calendars, travellers, quotes, quoteTtlSeconds)],
      },
      {
        event: BookStayCommandEvent,
        handlers: [new BookStayCommandHandler(listingTerms, calendars, quotes, bookings)],
      },
    ],
    queries: [
      new SearchListingsQueryHandler(listingTerms, calendars),
      new GetCalendarQueryHandler(listingTerms, calendars),
      new GetQuoteQueryHandler(quotes),
      new GetBookingQueryHandler(bookings),
      new GetMyBookingsQueryHandler(bookings),
      new GetListingBookingsQueryHandler(listingTerms, bookings),
    ],
  });
}
