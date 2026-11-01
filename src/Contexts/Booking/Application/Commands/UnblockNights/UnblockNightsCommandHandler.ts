import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { requireHostOf } from '@Contexts/Booking/Application/Commands/requireHostOf';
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
  ) {
    super();
  }

  async execute(event: UnblockNightsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const { listingId, from, to } = event.payload;
    const host = await requireHostOf(this.listings, listingId, caller.data.value);
    if (host.isFailure()) return host;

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
