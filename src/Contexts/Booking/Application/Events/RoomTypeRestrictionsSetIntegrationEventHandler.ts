import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { RoomTypeRestrictionsSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRestrictionChange } from '@Contexts/Booking/Domain/Calendar/NightRestrictions';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * The reaction to Hotels' word that the channel manager restricted some nights of a room type (the hotel-distribution storm): each unit's
 * calendar sets those restrictions, as its host would through SetNightRestrictions, a restriction the channel manager did not say (null)
 * keeping what the night had. A unit's listing that is gone is left as it is; restrictions the calendar refuses (a least number of nights
 * out of bounds) leave that unit as it was, and are logged. Delivered twice, the same restrictions record nothing.
 */
export class RoomTypeRestrictionsSetIntegrationEventHandler extends EventHandler<RoomTypeRestrictionsSetIntegrationEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: RoomTypeRestrictionsSetIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const changes: NightRestrictionChange[] = event.payload.nights.map(night => ({
      date: night.date,
      ...(night.minNightsFromArrival !== null ? { minNightsFromArrival: night.minNightsFromArrival } : {}),
      ...(night.closedToArrival !== null ? { closedToArrival: night.closedToArrival } : {}),
      ...(night.closedToDeparture !== null ? { closedToDeparture: night.closedToDeparture } : {}),
    }));

    for (const listingId of event.payload.unitIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) continue;

      const host = new Id(listing.hostId);
      const calendar =
        (await this.calendars.findByListing(listingId)) ?? ListingCalendar.create({ listingId, hostId: host });
      const restricted = calendar.restrict({ id: host, managesOrganisation: false }, changes, at);
      if (restricted.isFailure()) {
        context.logger?.warn(`Unit ${listingId} not restricted: ${restricted.error.message}`, {
          traceId: context.traceId,
        });
        continue;
      }

      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
      publishDomainEvents(calendar, context);
    }
    return Result.ok();
  }
}
