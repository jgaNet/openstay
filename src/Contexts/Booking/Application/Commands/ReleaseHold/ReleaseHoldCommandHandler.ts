import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

import { ReleaseHoldCommandEvent } from './ReleaseHoldCommandEvent';

/** Ends the caller's hold now: the hold records that it was released, and the calendar frees its nights, in one transaction. */
export class ReleaseHoldCommandHandler extends CommandHandler<ReleaseHoldCommandEvent> {
  constructor(
    private readonly holds: IHoldRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReleaseHoldCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const hold = await this.holds.findById(payload.holdId);
    if (!hold) return Result.fail(new NotFoundException('Booking', 'Hold not found'));

    const released = hold.releaseBy(by.data, this.clock());
    if (released.isFailure()) return released;

    const calendar = await this.calendars.findByListing(hold.listingId);
    if (calendar && HoldOnCalendar.freeNights(calendar, hold)) {
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      this.publishDomainEvents(calendar, context);
    }

    const savedHold = await this.holds.save(hold);
    if (savedHold.isFailure()) return savedHold;

    this.publishDomainEvents(hold, context);
    return Result.ok();
  }
}
