import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { UnitsOpenedByChannelIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * The reaction to Hotels' word that the channel manager opened some nights of some units, or that the establishment was disconnected (the
 * hotel-distribution storm): each unit's calendar frees those of the nights the channel manager had closed, and no other. A unit with no
 * calendar has nothing closed. Delivered twice, the nights already open record nothing.
 */
export class UnitsOpenedByChannelIntegrationEventHandler extends EventHandler<UnitsOpenedByChannelIntegrationEvent> {
  constructor(
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: UnitsOpenedByChannelIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    for (const unit of event.payload.units) {
      const calendar = await this.calendars.findByListing(unit.unitId);
      if (!calendar) continue;
      calendar.openByChannel(unit.nights, at);

      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
      publishDomainEvents(calendar, context);
    }
    return Result.ok();
  }
}
