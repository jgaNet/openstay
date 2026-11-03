import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult, Result } from '@Architecture/Domain';

import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountsIntegrationEvents';

import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

/**
 * Accounts says an account closed: each hold it had running is released, and its nights are freed, in the transaction of this
 * reaction. A closed account keeps no hold; its contact is never shown again, which Accounts answers (docs/adr/0051).
 */
export class AccountClosedIntegrationEventHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private readonly holds: IHoldRepository,
    private readonly calendars: IListingCalendarRepository,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const running = await this.holds.runningOf(event.payload.accountId, new Date());
    for (const hold of running) {
      const released = hold.release();
      if (released.isFailure()) return released;

      const calendar = await this.calendars.findByListing(hold.listingId);
      if (calendar) {
        const freed = calendar.releaseNights(hold.id.value);
        if (freed.isFailure()) return freed;

        const savedCalendar = await this.calendars.save(calendar);
        if (savedCalendar.isFailure()) return savedCalendar;
        publishDomainEvents(calendar, context);
      }

      const saved = await this.holds.save(hold);
      if (saved.isFailure()) return saved;
      publishDomainEvents(hold, context);
    }
    return Result.ok();
  }
}
