import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NightAvailability } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetCalendarQuery = { listingId: string; from: unknown; to: unknown };

/**
 * The calendar of a listing for a range of nights: whether each one may be booked, in date order. Anyone may read
 * the calendar of a published listing; any other listing is its host's to read, and to anyone else it does not exist.
 */
export class GetCalendarQueryHandler extends QueryHandler<
  IListingTerms,
  GetCalendarQuery,
  IResult<NightAvailability[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
  ) {
    super(listings);
  }

  async execute(
    { listingId, from, to }: GetCalendarQuery,
    context: ExecutionContext,
  ): Promise<IResult<NightAvailability[]>> {
    const range = NightRange.create({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    const listing = await this.queries.findById(listingId);
    if (!listing || !canBeSeenBy(listing, context.auth.subjectId)) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }

    const nights = range.data.nights();
    const calendar = await this.calendars.findByListing(listingId);
    return Result.ok(calendar ? calendar.availability(nights) : nights.map(date => ({ date, available: true })));
  }
}

/** A published listing is seen by anyone; any other one by its host alone. The rule Listings states, in Booking's words. */
function canBeSeenBy(listing: ListingTerms, callerId: string | undefined): boolean {
  return listing.status === 'published' || (callerId !== undefined && callerId === listing.hostId);
}
