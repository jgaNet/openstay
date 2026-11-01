import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { IHolds } from '@Contexts/Booking/Application/Ports/IHolds';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';

/**
 * The traveller who holds nights gives the hold up while it runs: the hold records it, and the calendar frees the nights it took,
 * in the same transaction (ADR 24). Anyone else is told the hold is not found, as the reads and the decisions do (ADR 7, ADR 9).
 */
export class ReleaseHoldCommandHandler extends CommandHandler<ReleaseHoldCommandEvent> {
  constructor(
    private holds: IHolds,
    private calendars: IListingCalendars,
  ) {
    super();
  }

  async execute({ payload }: ReleaseHoldCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const hold = await this.holds.load(payload.holdId);
    if (!hold || hold.travellerId !== who) return Result.fail(new NotFoundException('Booking', 'Hold not found'));

    const released = hold.release({ at: new Date().toISOString() });
    if (released.isFailure()) return released;

    const calendar = await this.calendars.load(hold.listingId);
    if (!calendar) return Result.fail(new NotFoundException('Booking', 'Calendar not found'));
    HoldOnCalendar.unplace({ hold, calendar });

    const savedHold = await this.holds.save(hold);
    if (savedHold.isFailure()) return savedHold;
    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    this.publishDomainEvents(hold, context);
    this.publishDomainEvents(calendar, context);
    return Result.ok();
  }
}
