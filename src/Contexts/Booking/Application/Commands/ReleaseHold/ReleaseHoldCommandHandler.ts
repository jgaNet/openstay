import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

import { ReleaseHoldCommandEvent } from './ReleaseHoldCommandEvent';

/**
 * Ends the caller's hold now: the hold records that it was released, and the calendar frees its nights, in one transaction. A hold of a
 * group ends with its group (the group-holds storm): every other hold of it still running is released with it, each recording
 * HoldReleased and freeing its nights, in the same transaction; a hold of it a booking used is not running, and is kept.
 */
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

    const at = this.clock();
    const released = hold.releaseBy(by.data, at);
    if (released.isFailure()) return released;

    const withIt = hold.groupId === null ? [] : await this.holds.findRunningByGroup(hold.groupId, at);
    const ending = [hold, ...withIt.filter(other => other.id !== hold.id)];
    for (const other of ending.slice(1)) {
      const releasedWithIt = other.releaseBy(by.data, at);
      if (releasedWithIt.isFailure()) return releasedWithIt;
    }

    const freed: ListingCalendar[] = [];
    for (const each of ending) {
      const calendar = await this.calendars.findByListing(each.listingId);
      if (calendar && HoldOnCalendar.freeNights(calendar, each)) {
        const savedCalendar = await this.calendars.save(calendar);
        if (savedCalendar.isFailure()) return savedCalendar;
        freed.push(calendar);
      }

      const savedHold = await this.holds.save(each);
      if (savedHold.isFailure()) return savedHold;
    }

    for (const calendar of freed) this.publishDomainEvents(calendar, context);
    for (const each of ending) this.publishDomainEvents(each, context);
    return Result.ok();
  }
}
