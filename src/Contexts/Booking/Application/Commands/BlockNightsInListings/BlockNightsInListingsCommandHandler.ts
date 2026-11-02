import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Booking/Application/ListingCallers';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { NoListingNamed } from '@Contexts/Booking/Domain/Calendar/CalendarExceptions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { BlockNightsInListingsCommandEvent } from './BlockNightsInListingsCommandEvent';

/**
 * Blocks the nights of a range in several listings at once, for their host. Every listing named is asked first: a
 * listing that does not exist, that is not the caller's, or that holds or has booked one of the nights refuses the
 * whole request, and nothing is saved. Otherwise every calendar is saved in the one transaction, so each keeps its
 * version check: a booking made at the same moment on the same nights is refused by the calendar's version, and the
 * base handler re-reads and re-decides, so that one of the two wins and never both. A listing named twice is blocked once.
 */
export class BlockNightsInListingsCommandHandler extends CommandHandler<BlockNightsInListingsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: BlockNightsInListingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const listingIds = [...new Set(payload.listingIds)];
    if (listingIds.length === 0) return Result.fail(new NoListingNamed());

    const changed: ListingCalendar[] = [];
    for (const listingId of listingIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

      const calendar =
        (await this.calendars.findByListing(listingId)) ??
        ListingCalendar.create({ listingId, hostId: new Id(listing.hostId) });

      const blocked = calendar.block(await callerOf(listing.organisationId, by.data, this.collaborators), range.data);
      if (blocked.isFailure()) return blocked;
      changed.push(calendar);
    }

    for (const calendar of changed) {
      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
    }

    changed.forEach(calendar => this.publishDomainEvents(calendar, context));
    return Result.ok();
  }
}
