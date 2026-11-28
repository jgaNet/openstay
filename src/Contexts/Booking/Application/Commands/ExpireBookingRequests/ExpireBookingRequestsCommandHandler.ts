import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

import { ExpireBookingRequestsCommandEvent } from './ExpireBookingRequestsCommandEvent';

/** At most this many requests are expired by one run; a longer backlog is taken by the next run. */
export const EXPIRY_BATCH = 100;

/**
 * Expires the requests whose time has passed, and frees the nights they held, in one transaction: each request records
 * that it expired, and each calendar that lost a hold records that its nights were freed. A request already read as
 * expired needs no run to be free; the run writes its history and releases what it held. The events are published after
 * the transaction's writes, as every handler publishes them.
 */
export class ExpireBookingRequestsCommandHandler extends CommandHandler<ExpireBookingRequestsCommandEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: ExpireBookingRequestsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const due = await this.bookings.findRequestsPastTime(at, EXPIRY_BATCH);

    const loaded = new Map<string, ListingCalendar | null>();
    const released = new Set<ListingCalendar>();
    for (const booking of due) {
      const expired = booking.expire(at);
      if (expired.isFailure()) return expired;

      if (!loaded.has(booking.listingId)) {
        loaded.set(booking.listingId, await this.calendars.findByListing(booking.listingId));
      }
      const calendar = loaded.get(booking.listingId);
      if (calendar && calendar.release(new Id(booking.id))) released.add(calendar);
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
    return Result.ok({ expired: due.length });
  }
}
