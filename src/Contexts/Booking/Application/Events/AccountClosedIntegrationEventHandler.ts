import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { HoldOnCalendar } from '@Contexts/Booking/Domain/Hold/HoldOnCalendar';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';
import { IOutsideStayRepository } from '@Contexts/Booking/Domain/OutsideStay/Ports/IOutsideStayRepository';

/**
 * The anti-corruption reaction to Accounts' word that an account closed (ADR 52): the traveller's running holds end, and their
 * nights go back to the calendars. Each hold is released with its nights in the same transaction, as a release by its traveller
 * is. Nothing here shows the closed account's contact: Booking reads it from Accounts, which has none for a closed account.
 * The guests' names of the stays a closed host took elsewhere are erased at once; the stays and their figures stay (the outside-stays storm).
 */
export class AccountClosedIntegrationEventHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private readonly holds: IHoldRepository,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
    private readonly outsideStays: IOutsideStayRepository,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const running = await this.holds.findRunningByTraveller(event.payload.accountId, at);

    for (const hold of running) {
      const released = hold.releaseOfClosedAccount(at);
      if (released.isFailure()) return released;

      const calendar = await this.calendars.findByListing(hold.listingId);
      if (calendar && HoldOnCalendar.freeNights(calendar, hold)) {
        const savedCalendar = await this.calendars.save(calendar);
        if (savedCalendar.isFailure()) return savedCalendar;
        publishDomainEvents(calendar, context);
      }

      const savedHold = await this.holds.save(hold);
      if (savedHold.isFailure()) return savedHold;
      publishDomainEvents(hold, context);
    }

    for (const stay of await this.outsideStays.findKeepingGuestOf(event.payload.accountId)) {
      if (!stay.eraseGuestOfClosedHost(at)) continue;
      const savedStay = await this.outsideStays.save(stay);
      if (savedStay.isFailure()) return savedStay;
      publishDomainEvents(stay, context);
    }
    return Result.ok();
  }
}
