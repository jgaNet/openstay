import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { IHolds } from '@Contexts/Booking/Application/Ports/IHolds';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';

/**
 * A closed account's holds are released, and their nights are free again, as the traveller releasing them would free them (feature 50,
 * ADR 54). The reaction runs in one transaction: each hold and its calendar are saved and their facts published, or none of them is.
 */
export class ReleaseHoldsOfClosedAccountHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private holds: IHolds,
    private calendars: IListingCalendars,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = new Date().toISOString();
    for (const hold of await this.holds.findRunning(event.payload.accountId, at)) {
      const released = hold.release({ at });
      if (released.isFailure()) return released;

      const calendar = await this.calendars.load(hold.listingId);
      if (!calendar) return Result.fail(new NotFoundException('Booking', 'Calendar not found'));
      HoldOnCalendar.unplace({ hold, calendar });

      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
      const savedCalendar = await this.calendars.save(calendar);
      if (savedCalendar.isFailure()) return savedCalendar;

      publishDomainEvents(hold, context);
      publishDomainEvents(calendar, context);
    }
    return Result.ok();
  }
}
