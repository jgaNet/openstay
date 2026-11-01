import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { BlockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandHandler';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { UnblockNightsCommandHandler } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandHandler';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { ListingsAsTerms } from '@Contexts/Booking/Infrastructure/ListingsAsTerms';
import { SqliteCalendars } from '@Contexts/Booking/Infrastructure/SqliteCalendars';
import { publishedListings, termsOfListings } from '@Contexts/Listings/module.local';

const listingTerms = new ListingsAsTerms(publishedListings, termsOfListings);
const calendars = new SqliteCalendars(SqliteDatabase.shared);

/**
 * The Booking context: the search, which asks Listings for the published listings through a port it owns (ListingTerms,
 * ADR 4) and keeps those its calendars allow; and the calendar of each listing, which its host blocks and frees and
 * anyone who sees the listing reads (ADR 5).
 */
export const localBookingModule = new Module({
  name: 'Booking',
  commands: [
    { event: BlockNightsCommandEvent, handlers: [new BlockNightsCommandHandler(listingTerms, calendars)] },
    { event: UnblockNightsCommandEvent, handlers: [new UnblockNightsCommandHandler(listingTerms, calendars)] },
  ],
  queries: [
    new SearchListingsQueryHandler(listingTerms, calendars),
    new GetCalendarQueryHandler(listingTerms, calendars),
  ],
});
