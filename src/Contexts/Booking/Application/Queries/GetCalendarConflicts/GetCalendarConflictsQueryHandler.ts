import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { CalendarConflictView } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetCalendarConflictsQuery = { listingId: string };

/**
 * The conflicts of a listing as they are now (feature 97): imported events that share nights with a confirmed booking, in the order
 * of the booking's check-in, then UID. Read by its host and by the owners, managers and viewers of its organisation; to anyone else
 * the listing is not there.
 */
export class GetCalendarConflictsQueryHandler extends QueryHandler<
  IListingTerms,
  GetCalendarConflictsQuery,
  IResult<CalendarConflictView[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super(listings);
  }

  async execute(
    { listingId }: GetCalendarConflictsQuery,
    context: ExecutionContext,
  ): Promise<IResult<CalendarConflictView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.queries.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    const reads =
      by.data.value === listing.hostId ||
      (await readsThroughOrganisation(listing.organisationId, by.data.value, this.collaborators));
    if (!reads) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const calendar = await this.calendars.findByListing(listingId);
    return Result.ok(calendar ? calendar.calendarConflicts() : []);
  }
}
