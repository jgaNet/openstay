import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { NightAvailability } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetCalendarQuery = { listingId: string; from: unknown; to: unknown };

/**
 * The calendar of a listing for a range of nights: whether each one may be booked, and whether an outside calendar blocks
 * it (feature 96), in date order. Anyone may read
 * the calendar of a published listing; any other listing is read by its host and by the members of its organisation
 * (ADR 27), and to anyone else it does not exist.
 */
export class GetCalendarQueryHandler extends QueryHandler<
  IListingTerms,
  GetCalendarQuery,
  IResult<NightAvailability[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly clock: Clock,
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
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const callerId = context.auth.subjectId;
    const member =
      listing.status !== 'published' && callerId !== undefined
        ? await readsThroughOrganisation(listing.organisationId, callerId, this.collaborators)
        : false;
    if (!canBeSeenBy(listing, callerId, member)) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }

    const nights = range.data.nights();
    const calendar = await this.calendars.findByListing(listingId);
    return Result.ok(
      calendar
        ? calendar.availability(nights, this.clock())
        : nights.map(date => ({ date, available: true, source: null })),
    );
  }
}

/** A published listing is seen by anyone; any other one by its host and the members of its organisation (ADR 27). */
function canBeSeenBy(listing: ListingTerms, callerId: string | undefined, member: boolean): boolean {
  return listing.status === 'published' || (callerId !== undefined && (callerId === listing.hostId || member));
}
