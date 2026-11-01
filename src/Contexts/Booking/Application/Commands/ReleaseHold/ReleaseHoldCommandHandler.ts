import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * The traveller releases a hold they made while it runs. For anyone else the hold does not exist. A hold that was
 * released, used or has run out is refused, named. The nights it held are freed in the same transaction as the release.
 */
export class ReleaseHoldCommandHandler extends CommandHandler<ReleaseHoldCommandEvent> {
  constructor(
    private readonly holds: IHoldRepository,
    private readonly calendars: IListingCalendarRepository,
  ) {
    super();
  }

  async execute(event: ReleaseHoldCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const { id } = event.payload;
    const hold = await this.holds.findById(new Id(id));
    if (!hold || hold.travellerId !== caller.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Hold not found', { id }));
    }

    const released = hold.release();
    if (released.isFailure()) return released;

    const calendar = await this.calendars.findByListing(hold.listingId);
    if (calendar) {
      const freed = calendar.releaseNights(hold.id.value);
      if (freed.isFailure()) return freed;
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      this.publishDomainEvents(calendar, context);
    }

    const saved = await this.holds.save(hold);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(hold, context);
    return Result.ok();
  }
}
