import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { IListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';
import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';

/**
 * The listing's terms say who its host is (storm hot spot); the calendar decides whether the caller is
 * that host and whether the range is one. A listing nobody touched the calendar of gets one.
 */
export class BlockNightsCommandHandler extends CommandHandler<BlockNightsCommandEvent> {
  constructor(
    private readonly calendars: IListingCalendarRepository,
    private readonly listings: IListingTerms,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
  }

  async execute({ payload }: BlockNightsCommandEvent, context: ExecutionContext): Promise<IResult<void>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.of(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', payload));

    const calendar = (await this.calendars.findByListing(listing.id)) ?? ListingCalendar.open(listing.id);
    const changed = calendar.block(
      { from: payload.from, to: payload.to },
      caller.data,
      new Id(listing.hostId),
      this.now(),
    );
    if (changed.isFailure()) return changed;

    const saved = await this.calendars.save(calendar);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
