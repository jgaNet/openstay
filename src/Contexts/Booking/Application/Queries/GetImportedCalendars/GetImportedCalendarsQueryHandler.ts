import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { ImportedCalendarView } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetImportedCalendarsQuery = { listingId: string };

/**
 * The outside calendars a listing follows, in the order given, each with when it was last fetched and last fetched
 * successfully (feature 96), and why its last fetch failed, null once one reads it (the calendar-sync-health storm). Read by its host and by the owners, managers and viewers of its organisation; to anyone else
 * the listing is not there.
 */
export class GetImportedCalendarsQueryHandler extends QueryHandler<
  IListingTerms,
  GetImportedCalendarsQuery,
  IResult<ImportedCalendarView[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super(listings);
  }

  async execute(
    { listingId }: GetImportedCalendarsQuery,
    context: ExecutionContext,
  ): Promise<IResult<ImportedCalendarView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.queries.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    const reads =
      by.data.value === listing.hostId ||
      (await readsThroughOrganisation(listing.organisationId, by.data.value, this.collaborators));
    if (!reads) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const calendar = await this.calendars.findByListing(listingId);
    return Result.ok(calendar ? calendar.importedCalendars() : []);
  }
}
