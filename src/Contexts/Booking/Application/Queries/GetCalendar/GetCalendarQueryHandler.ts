import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { CalendarNight } from '@Contexts/Booking/Application/ReadModel/CalendarNight';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

/** The calendar asked for: a listing, and a range of nights from `from` up to the night before `to`. */
export interface GetCalendarQuery {
  listingId: string;
  from: string;
  to: string;
}

/**
 * Anyone who can see a listing reads its calendar: one entry per night of the range, in date order, saying whether
 * the night can be booked. For anyone else the listing does not exist. A range is refused when it makes no sense.
 */
export class GetCalendarQueryHandler extends QueryHandler<IListingTerms, GetCalendarQuery, IResult<CalendarNight[]>> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarQueries,
  ) {
    super(listings);
  }

  async execute(
    { listingId, from, to }: GetCalendarQuery,
    context: ExecutionContext,
  ): Promise<IResult<CalendarNight[]>> {
    const range = NightRange.from({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    const seen = await this.queries.visibleTo(listingId, context.auth.subjectId || undefined);
    if (!seen) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));

    const blocked = new Set(await this.calendars.blockedNights(listingId, range.data.from, range.data.to));
    return Result.ok(range.data.nights.map(date => ({ date, available: !blocked.has(date) })));
  }
}
