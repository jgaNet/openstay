import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICalendarLinkSecrets } from '@Contexts/Booking/Application/Ports/ICalendarLinkSecrets';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export type GetCalendarLinkQuery = { listingId: string };

/** How many times the secret is written again when the calendar changed between its read and its write. */
const ATTEMPTS = 3;

/**
 * The secret address of a listing's calendar, for its host and the managers of its organisation; anyone else is told the
 * listing is not there. The address is made the first time it is read, and is the same on every later read (feature 95).
 * Making it is the one write a read does, and it is idempotent: a second read finds the address already made.
 */
export class GetCalendarLinkQueryHandler extends QueryHandler<
  IListingTerms,
  GetCalendarLinkQuery,
  IResult<{ secret: string }>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
    private readonly secrets: ICalendarLinkSecrets,
  ) {
    super(listings);
  }

  async execute({ listingId }: GetCalendarLinkQuery, context: ExecutionContext): Promise<IResult<{ secret: string }>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.queries.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const caller = await callerOf(listing.organisationId, by.data, this.collaborators);
    if (!caller.managesOrganisation && caller.id.value !== listing.hostId) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }

    let last: IResult<{ secret: string }> = Result.fail(new NotFoundException('Booking', 'Listing not found'));
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const calendar =
        (await this.calendars.findByListing(listingId)) ??
        ListingCalendar.create({ listingId, hostId: new Id(listing.hostId) });

      // A read of a calendar that has its address writes nothing: the address it has is the answer.
      if (calendar.calendarLink !== null) return Result.ok({ secret: calendar.calendarLink });

      const made = calendar.ensureLink(caller, this.secrets.generate());
      if (made.isFailure()) return Result.fail(made.error);

      const saved = await this.calendars.save(calendar);
      if (saved.isSuccess()) return Result.ok({ secret: made.data });
      last = Result.fail(saved.error);
      if (saved.error.type !== 'ConcurrencyConflict') return last;
    }
    return last;
  }
}
