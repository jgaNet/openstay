import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitAttachedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ITimeZoneLocator } from '@Contexts/Listings/Application/Ports/ITimeZoneLocator';

/**
 * The reaction to Hotels' word that a listing became a unit of a room type (ADR 109): the listing is kept out of the search on its own,
 * and, when the fact carries its establishment's point, placed there as its host would place it (the establishment-location storm);
 * nothing else of it changes. A listing already out of the search and at the point — the same fact delivered twice — records nothing;
 * an archived one is not placed.
 */
export class UnitAttachedIntegrationEventHandler extends EventHandler<UnitAttachedIntegrationEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly zones: ITimeZoneLocator,
  ) {
    super();
  }

  async execute(event: UnitAttachedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { listingId, location: point } = event.payload;
    let location: Location | null = null;
    if (point) {
      const made = Location.create(point);
      if (made.isFailure()) return made;
      location = made.data;
    }

    const listing = await this.listings.findById(listingId);
    if (!listing) return Result.ok();
    const unlisted = listing.unlist();
    // Placed as its host would place it (LocateListing), unless it is archived or at the point already.
    let placing = false;
    if (location !== null && listing.status !== ListingStatus.ARCHIVED && !listing.location?.equals(location)) {
      const placed = listing.locate(
        { id: listing.hostId, managesOrganisation: false },
        location,
        await this.zones.zoneAt(location.value.latitude, location.value.longitude),
      );
      if (placed.isFailure()) return placed;
      placing = true;
    }
    if (!unlisted && !placing) return Result.ok();

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    publishDomainEvents(listing, context);
    return Result.ok();
  }
}
