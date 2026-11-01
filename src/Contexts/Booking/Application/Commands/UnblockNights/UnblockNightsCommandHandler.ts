import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { requireManagerOf } from '@Contexts/Booking/Application/Access/listingAccess';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * The host of a listing frees a range of its nights. A listing with no calendar has no night blocked, so there is
 * nothing to free and nothing is saved.
 */
export class UnblockNightsCommandHandler extends CommandHandler<UnblockNightsCommandEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: UnblockNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const { listingId, from, to } = event.payload;
    const managed = await requireManagerOf(this.listings, this.collaborators, listingId, caller.data.value);
    if (managed.isFailure()) return managed;

    const range = NightRange.from({ from, to });
    if (range.isFailure()) return range;

    const calendar = await this.calendars.findByListing(listingId);
    if (!calendar) return Result.ok();

    const freed = calendar.unblockNights(range.data);
    if (freed.isFailure()) return freed;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
