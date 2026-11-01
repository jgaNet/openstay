import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { IBookings } from '@Contexts/Booking/Application/Ports/IBookings';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * The sweep that expires the requests nobody decided in time (ADR 8). The composition root runs it on a timer: no caller asks
 * for it, so it is no command, and the expiry it records is recorded by nobody in particular.
 *
 * Each due request is expired in a transaction of its own, read afresh, so a request its host decided meanwhile is left as it
 * is. Expiring it releases the nights it held, in the same transaction, and records what happened: BookingRequestExpired and
 * NightsReleased, durable with the state they describe (ADR 24). The read side already shows the request as expired once its
 * time is up, so the sweep only makes that true in the store and frees the nights for good.
 */
export class ExpireBookingRequestsSweep {
  constructor(
    private bookings: IBookings,
    private calendars: IListingCalendars,
  ) {}

  /** Expires every request whose time is up at `at`; answers how many it expired. */
  async run(context: ExecutionContext, at: string = new Date().toISOString()): Promise<number> {
    const due = await this.bookings.findRequestsDueBefore(at);

    let expired = 0;
    for (const booking of due) {
      const result = await context.withTransaction(() => this.expireOne(booking._id.value, at, context));
      if (result.isFailure()) {
        context.logger?.warn(`The request ${booking._id.value} was not expired: ${result.error.message}`, {
          traceId: context.traceId,
        });
      } else if (result.data) {
        expired++;
      }
    }
    return expired;
  }

  /** Answers whether this call expired the request: false when it was decided, or not yet due, by the time it was read. */
  private async expireOne(bookingId: string, at: string, context: ExecutionContext): Promise<IResult<boolean>> {
    const booking = await this.bookings.load(bookingId);
    if (!booking || booking.statusAt(at) !== 'expired') return Result.ok(false);

    const expired = booking.expire({ at });
    if (expired.isFailure()) return Result.fail(expired.error);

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
