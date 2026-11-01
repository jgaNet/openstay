import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { requireManagerOf } from '@Contexts/Booking/Application/Access/listingAccess';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { NoListingNamed } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * The host blocks the same range of nights in several of their listings, all or nothing. Each listing is decided as
 * BlockNights decides one: the caller hosts it, and its calendar can take the block (a night booked, requested or held
 * refuses it). The calendars are all saved in the command's one transaction, each with its version check, so a booking
 * made at the same moment refuses the block or is refused by it, never both. A repeated listing is changed once.
 */
export class BlockNightsInListingsCommandHandler extends CommandHandler<BlockNightsInListingsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: BlockNightsInListingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const { listingIds, from, to } = event.payload;
    if (listingIds.length === 0) return Result.fail(new NoListingNamed());

    const range = NightRange.from({ from, to });
    if (range.isFailure()) return range;

    const changed: ListingCalendar[] = [];
    for (const listingId of new Set(listingIds)) {
      const managed = await requireManagerOf(this.listings, this.collaborators, listingId, caller.data.value);
      if (managed.isFailure()) return managed;

      const calendar = (await this.calendars.findByListing(listingId)) ?? ListingCalendar.create({ listingId });
      const blocked = calendar.blockNights(range.data);
      if (blocked.isFailure()) return blocked;
      changed.push(calendar);
    }

    for (const calendar of changed) {
      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
    }

    for (const calendar of changed) this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
