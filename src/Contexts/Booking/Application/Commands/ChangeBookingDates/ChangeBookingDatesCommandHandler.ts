import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { DateChange } from '@Contexts/Booking/Application/DateChange';
import { IApprovals } from '@Contexts/Booking/Application/Ports/IApprovals';
import { settleApproval } from '@SharedKernel/Application/Approvals';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { digestOfDateChange } from '@Contexts/Booking/Domain/Booking/DateChangeDigest';

import { ChangeBookingDatesCommandEvent } from './ChangeBookingDatesCommandEvent';

/**
 * Moves a confirmed booking to other dates, for the traveller who made it. The new stay is priced as `DateChange` prepares it — the
 * one preparation the preview answers and the command decides on — then the booking changes its dates and the calendar takes the
 * new nights, and both are saved in one transaction, so that a concurrent taker of a night is refused by the calendar's version,
 * and the base handler reads again. The booking keeps its policy, house rules and guests; the host is not told.
 *
 * A change asked for with an approval (ADR 100) uses it before its transaction: the approval must be the caller's, granted, still
 * valid, never used, for this operation and for the change's digest as it is now — the booking, its status, its dates and total,
 * the new dates and what they cost today. A booking, a term or a price that changed in between is a mismatch. A change the command
 * then refuses gives the approval back; a change the preparation already refuses touches no approval, and is refused by its name.
 */
export class ChangeBookingDatesCommandHandler extends CommandHandler<ChangeBookingDatesCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly dateChange: DateChange,
    private readonly approvals: IApprovals,
    private readonly clock: Clock,
  ) {
    super();
  }

  override async handle(
    operation: IOperation<ChangeBookingDatesCommandEvent>,
  ): Promise<IOperation<ChangeBookingDatesCommandEvent>> {
    const { payload } = operation.event;
    const accountId = operation.context.auth.subjectId;
    if (payload.approvalId === undefined || !accountId) return super.handle(operation);

    const booking = await this.bookings.findById(payload.bookingId);
    let digest = '';
    if (booking) {
      const prepared = await this.dateChange.prepare({
        booking,
        by: new Id(accountId),
        checkIn: payload.checkIn,
        checkOut: payload.checkOut,
        at: this.clock(),
      });
      if (prepared.isFailure()) return super.handle(operation);
      digest = digestOfDateChange(prepared.data.binding);
    }
    const used = await this.approvals.use(
      payload.approvalId,
      accountId,
      operation.context.auth.clientId ?? null,
      'ChangeBookingDates',
      { id: payload.bookingId, arguments: { checkIn: payload.checkIn, checkOut: payload.checkOut } },
      digest,
      this.clock(),
    );
    if (used.isFailure()) return operation.failed(used.error);

    const changed = await super.handle(operation);
    await settleApproval(this.approvals, payload.approvalId, accountId, changed, this.clock());
    return changed;
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ChangeBookingDatesCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ChangeBookingDatesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return by;

    const booking = await this.bookings.findById(payload.bookingId);
    if (!booking) return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    const at = this.clock();
    const prepared = await this.dateChange.prepare({
      booking,
      by: by.data,
      checkIn: payload.checkIn,
      checkOut: payload.checkOut,
      at,
    });
    if (prepared.isFailure()) return prepared;
    const { stay, quote, calendar, paymentStarted, nightCap } = prepared.data;

    const changed = booking.changeDates({
      by: by.data,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      lines: quote.lines,
      nightlyPrices: quote.nightlyPrices,
      paymentStarted,
      at,
    });
    if (changed.isFailure()) return changed;
    const taken = calendar.take(new Id(booking.id), stay.nightList, { at, nightCap });
    if (taken.isFailure()) return taken;

    const savedCalendar = await this.calendars.save(calendar);
    if (savedCalendar.isFailure()) return savedCalendar;

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return savedBooking;

    this.publishDomainEvents(calendar, context);
    this.publishDomainEvents(booking, context);
    return Result.ok({ id: booking.id });
  }
}
