import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { UnitsBlockedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

/**
 * The reaction to Hotels' word that a few units of a room type were blocked (the hotels storm): each unit is a listing, and its
 * calendar blocks the nights as its host would through BlockNights, under the calendar's own rule — the one rule of what a night is
 * (ADR 5). A unit's listing that is gone is left as it is; a calendar whose nights a booking or a hold took since Hotels chose the unit
 * refuses, and that unit is left as it is: the booking stands. Everything is saved in the reaction's transaction; nights already
 * blocked — the same fact delivered twice — stay blocked and record nothing.
 */
export class UnitsBlockedIntegrationEventHandler extends EventHandler<UnitsBlockedIntegrationEvent> {
  constructor(
    private readonly listings: IListingTerms,
    private readonly calendars: IListingCalendarRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: UnitsBlockedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const range = NightRange.create({ from: event.payload.from, to: event.payload.to });
    if (range.isFailure()) return range;
    const at = this.clock();

    for (const listingId of event.payload.unitIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) continue;

      const host = new Id(listing.hostId);
      const calendar =
        (await this.calendars.findByListing(listingId)) ?? ListingCalendar.create({ listingId, hostId: host });
      const blocked = calendar.block({ id: host, managesOrganisation: false }, range.data, at);
      if (blocked.isFailure()) {
        context.logger?.warn(`Unit ${listingId} not blocked: ${blocked.error.message}`, { traceId: context.traceId });
        continue;
      }

      const saved = await this.calendars.save(calendar);
      if (saved.isFailure()) return saved;
      publishDomainEvents(calendar, context);
    }
    return Result.ok();
  }
}
