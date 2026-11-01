import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { requireManagerOf } from '@Contexts/Booking/Application/Access/listingAccess';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * The host of a listing blocks a range of its nights: the caller is checked as the host, the range is checked,
 * the calendar is loaded (or started, for a listing with none yet), and saved with what changed.
 */
export class BlockNightsCommandHandler extends CommandHandler<BlockNightsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: BlockNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const { listingId, from, to } = event.payload;
    const managed = await requireManagerOf(this.listings, this.collaborators, listingId, caller.data.value);
    if (managed.isFailure()) return managed;

    const range = NightRange.from({ from, to });
    if (range.isFailure()) return range;

    const calendar = (await this.calendars.findByListing(listingId)) ?? ListingCalendar.create({ listingId });
    const blocked = calendar.blockNights(range.data);
    if (blocked.isFailure()) return blocked;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
