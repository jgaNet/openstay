import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandHandler';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { UnblockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandHandler';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { CalendarsOfListings } from '@Contexts/Booking/Infrastructure/CalendarsOfListings';
import { SqliteListingCalendars } from '@Contexts/Booking/Infrastructure/SqliteListingCalendars';

/**
 * The Booking context, wired to the database the application keeps its state in and to the terms of the listings it
 * asks Listings for (ADR 4). The calendars of the listings are kept here, one per listing (ADR 5); the search and the
 * calendar's reads answer from them, and the host's commands change them.
 */
export function bookingWiring(database: SqliteDatabase, listingTerms: IListingTerms): Module {
  const calendars = new SqliteListingCalendars(database);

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
    ],
    queries: [
      new SearchListingsQueryHandler(listingTerms, new CalendarsOfListings(calendars)),
      new GetCalendarQueryHandler(listingTerms, calendars),
    ],
  });
}
