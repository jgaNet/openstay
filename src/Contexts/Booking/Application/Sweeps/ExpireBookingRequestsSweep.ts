import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { Id, IResult, Result } from '@Architecture/Domain';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * The sweep that records the expiry of requests nobody decided: each request whose time has passed is expired, its nights
 * released and its expiry recorded, in a transaction of its own. Nothing waits for it: a request already reads as expired
 * at its time, and its nights are free from then on, so the sweep only writes the history. It is not a command, so no
 * one asks for it and no operation records it; a request that changed meanwhile is left alone, and one that loses a race
 * is picked up by the next sweep.
 */
export class ExpireBookingRequestsSweep {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
  ) {}

  /** Expires every request due by `at`; returns how many were expired. `at` is the moment of the sweep. */
  async run(context: ExecutionContext, at: Date = new Date()): Promise<number> {
    let expired = 0;
    for (const due of await this.bookings.findRequestsDueBy(at)) {
      const result = await context.withTransaction(() => this.expire(due.id, at, context));
      if (result.isSuccess()) expired++;
    }
    return expired;
  }

  private async expire(id: Id, at: Date, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(id);
    if (!booking) return Result.ok();

    const expired = booking.expire(at);
    if (expired.isFailure()) return expired;

    const calendar = await this.calendars.findByListing(booking.listingId);
    if (calendar) {
      const released = calendar.releaseNights(booking.id.value);
      if (released.isFailure()) return released;
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;
      publishDomainEvents(calendar, context);
    }

    const saved = await this.bookings.save(booking);
    if (saved.isFailure()) return saved;

    publishDomainEvents(booking, context);
    return Result.ok();
  }
}
