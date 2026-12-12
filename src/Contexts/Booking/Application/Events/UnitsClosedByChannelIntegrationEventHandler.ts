import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { UnitsClosedByChannelIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * The reaction to Hotels' word that the channel manager closed some nights of some units (the hotel-distribution storm): each unit is a
 * listing, and its calendar keeps those nights closed by the channel manager, apart from its host's blocks. A unit's listing that is gone is
 * left as it is. Everything is saved in the reaction's transaction; nights already closed — the same fact delivered twice — record nothing.
 */
export class UnitsClosedByChannelIntegrationEventHandler extends EventHandler<UnitsClosedByChannelIntegrationEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: UnitsClosedByChannelIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    for (const unit of event.payload.units) {
      const listing = await this.listings.findById(unit.unitId);
      if (!listing) continue;

      const calendar =
        (await this.calendars.findByListing(unit.unitId)) ??
        ListingCalendar.create({ listingId: unit.unitId, hostId: new Id(listing.hostId) });
      calendar.closeByChannel(unit.nights, at);

      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
      publishDomainEvents(calendar, context);
    }
    return Result.ok();
  }
}
