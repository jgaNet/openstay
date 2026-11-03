import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * The sweep that lapses the confirmed bookings nobody paid by their deadline (ADR 34). The composition root runs it on the jobs timer,
 * `JOBS_INTERVAL_SECONDS`: no caller asks for it, so it is no command, and the lapse it records is recorded by nobody in particular.
 *
 * Each due booking is lapsed in a transaction of its own, read afresh, so a booking paid meanwhile is left as it is. Lapsing it frees
 * its nights in the same transaction, and records BookingLapsed, durable with the state it describes (ADR 24). The booking's history
 * says it lapsed at its deadline, not at the moment the sweep noticed (ADR 10).
 */
export class LapseUnpaidBookingsSweep {
  constructor(
    private bookings: IBookings,
    private calendars: IListingCalendars,
  ) {}

  /** Lapses every booking whose payment deadline is up at `at`; answers how many it lapsed. */
  async run(context: ExecutionContext, at: string = new Date().toISOString()): Promise<number> {
    const due = await this.bookings.findUnpaidDueBefore(at);

    let lapsed = 0;
    for (const booking of due) {
      const result = await context.withTransaction(() => this.lapseOne(booking._id.value, at, context));
      if (result.isFailure()) {
        context.logger?.warn(`The booking ${booking._id.value} was not lapsed: ${result.error.message}`, {
          traceId: context.traceId,
        });
      } else if (result.data) {
        lapsed++;
      }
    }
    return lapsed;
  }

  /** Answers whether this call lapsed the booking: false when it was paid, or not yet due, by the time it was read. */
  private async lapseOne(bookingId: string, at: string, context: ExecutionContext): Promise<IResult<boolean>> {
    const booking = await this.bookings.load(bookingId);
    if (!booking || !booking.isLapseDue(at)) return Result.ok(false);

    const lapsed = booking.lapse({ at });
    if (lapsed.isFailure()) return Result.fail(lapsed.error);

    const range = NightRange.create({ from: booking.checkIn, to: booking.checkOut });
    if (range.isFailure()) return Result.fail(range.error);

    const calendar = await this.calendars.load(booking.listingId);
    calendar?.releaseNights({ bookingId, range: range.data });

    const savedBooking = await this.bookings.save(booking);
    if (savedBooking.isFailure()) return Result.fail(savedBooking.error);
    if (calendar) {
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return Result.fail(savedCalendar.error);
      publishDomainEvents(calendar, context);
    }

    publishDomainEvents(booking, context);
    return Result.ok(true);
  }
}
