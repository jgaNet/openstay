import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { LapseUnpaidBookingsCommandEvent } from './LapseUnpaidBookingsCommandEvent';

/** At most this many bookings lapse in one run; a longer backlog is taken by the next run. */
export const LAPSE_BATCH = 100;

/**
 * Lapses the confirmed bookings whose payment is past its deadline and is still not paid, and frees the nights they took, in one
 * transaction: each booking records that it lapsed, and each calendar that lost nights records that they were freed (ADR 34). The
 * events are published after the transaction's writes, as every handler publishes them.
 */
export class LapseUnpaidBookingsCommandHandler extends CommandHandler<LapseUnpaidBookingsCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: LapseUnpaidBookingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const due = await this.bookings.findUnpaidPastDue(at, LAPSE_BATCH);

    const loaded = new Map<string, ListingCalendar | null>();
    const released = new Set<ListingCalendar>();
    for (const booking of due) {
      const lapsed = booking.lapse(at);
      if (lapsed.isFailure()) return lapsed;

      if (!loaded.has(booking.listingId)) {
        loaded.set(booking.listingId, await this.calendars.findByListing(booking.listingId));
      }
      const calendar = loaded.get(booking.listingId);
      if (calendar && calendar.release(new Id(booking.id), { kept: true })) released.add(calendar);
    }

    for (const calendar of released) {
      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
    }
    for (const booking of due) {
      const saved = await this.bookings.save(booking);
      if (saved.isFailure()) return saved;
    }

    for (const calendar of released) this.publishDomainEvents(calendar, context);
    for (const booking of due) this.publishDomainEvents(booking, context);
    return Result.ok({ lapsed: due.length });
  }
}
