import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';
import { IListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';

/** A night of a listing's calendar, as a screen reads it. */
export interface CalendarNight {
  date: string;
  available: boolean;
}

export type CalendarRequest = { listingId: string; from?: unknown; to?: unknown };

/**
 * Anyone who can see the listing — anyone when it is published, its host whatever its state — reads its
 * calendar: one night per day from `from` to the night before `to`, in date order. To anyone else the
 * listing does not exist. The range is held to the rule a blocked range is (1 to 365 nights).
 */
export class GetCalendarQueryHandler extends QueryHandler<IListingTerms, CalendarRequest, IResult<CalendarNight[]>> {
  constructor(
    terms: IListingTerms,
    private readonly calendars: ICalendars,
  ) {
    super(terms);
  }

  async execute(
    { listingId, from, to }: CalendarRequest,
    context: ExecutionContext,
  ): Promise<IResult<CalendarNight[]>> {
    const listing = await this.queries.of(listingId);
    const visible = listing && (listing.status === 'published' || listing.hostId === context.auth.subjectId);
    if (!visible) return Result.fail(new NotFoundException('Booking', 'Listing not found', { listingId }));

    const range = NightRange.create(from, to);
    if (range.isFailure()) return range;

    const nights = range.data.nights;
    const taken = new Set(await this.calendars.takenAmong(listingId, nights));
    return Result.ok(nights.map(date => ({ date, available: !taken.has(date) })));
  }
}
