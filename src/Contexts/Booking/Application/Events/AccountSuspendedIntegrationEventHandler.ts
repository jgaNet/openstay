import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { AccountSuspendedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IBookingRepository } from '@Contexts/Booking/Domain/Booking/Ports/IBookingRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * The anti-corruption reaction to Accounts' word that an account was suspended (request 66). The host's listings leave search
 * and cannot be quoted, held or booked from now on, which Booking keeps from this word. Its stays to come (confirmed, checking in
 * after today) are cancelled by the platform, one by one: each is freed from its calendar and refunded in full, in the same
 * transaction, and each cancellation tells its traveller. A reaction that runs again finds nothing left to cancel, so a word
 * delivered twice cancels each booking once.
 */
export class AccountSuspendedIntegrationEventHandler extends EventHandler<AccountSuspendedIntegrationEvent> {
  constructor(
    private readonly bookings: IBookingRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly suspended: ISuspendedHosts,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: AccountSuspendedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = event.payload.accountId;
    await this.suspended.suspend(hostId);

    const at = this.clock();
    const stays = await this.bookings.findConfirmedStaysToComeOf(hostId, dayOf(at));
    for (const booking of stays) {
      const cancelled = booking.cancelByPlatform(at);
      if (cancelled.isFailure()) return cancelled;

      const calendar = await this.calendars.findByListing(booking.listingId);
      if (calendar && calendar.release(new Id(booking.id), { kept: true })) {
        const savedCalendar = await this.calendars.save(calendar);
        if (savedCalendar.isFailure()) return savedCalendar;
        publishDomainEvents(calendar, context);
      }

      const savedBooking = await this.bookings.save(booking);
      if (savedBooking.isFailure()) return savedBooking;
      publishDomainEvents(booking, context);
    }
    return Result.ok();
  }
}
