import { ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { Id, IResult, Result } from '@Architecture/Domain';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * The sweep that lapses the bookings nobody paid: each confirmed booking still unpaid past its deadline lapses, its nights
 * are released and the lapse is recorded, in a transaction of its own (docs/adr/0032-unpaid-bookings-lapse.md). It is not a
 * command: no one asks for it. A booking paid or changed meanwhile is left alone, and one that loses a race is picked up by
 * the next sweep.
 */
export class LapseUnpaidBookingsSweep {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
  ) {}

  /** Lapses every booking unpaid by `at`; returns how many lapsed. `at` is the moment of the sweep. */
  async run(context: ExecutionContext, at: Date = new Date()): Promise<number> {
    let lapsed = 0;
    for (const due of await this.bookings.findUnpaidDueBy(at)) {
      const result = await context.withTransaction(() => this.lapse(due.id, at, context));
      if (result.isSuccess()) lapsed++;
    }
    return lapsed;
  }

  private async lapse(id: Id, at: Date, context: ExecutionContext): Promise<IResult<unknown>> {
    const booking = await this.bookings.findById(id);
    if (!booking) return Result.ok();

    const lapsed = booking.lapse(at);
    if (lapsed.isFailure()) return lapsed;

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
