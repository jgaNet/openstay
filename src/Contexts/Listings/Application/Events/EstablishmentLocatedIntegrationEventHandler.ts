import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EstablishmentLocatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ITimeZoneLocator } from '@Contexts/Listings/Application/Ports/ITimeZoneLocator';

/**
 * The reaction to Hotels' word that an establishment was placed on the map (the establishment-location storm): each unit listing it
 * names is placed at the establishment's point as LocateListing would place it, acting as the listing's host, as the other reactions to
 * Hotels act (ListingLocated). A listing that is not there or is archived is skipped; one already at the point — the same fact delivered
 * twice — is left as it is and records nothing. Everything is saved in the reaction's transaction.
 */
export class EstablishmentLocatedIntegrationEventHandler extends EventHandler<EstablishmentLocatedIntegrationEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly zones: ITimeZoneLocator,
  ) {
    super();
  }

  async execute(event: EstablishmentLocatedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { latitude, longitude, unitIds } = event.payload;
    const location = Location.create({ latitude, longitude });
    if (location.isFailure()) return location;
    const zoneThere = await this.zones.zoneAt(latitude, longitude);

    for (const unitId of unitIds) {
      const listing = await this.listings.findById(unitId);
      if (!listing || listing.status === ListingStatus.ARCHIVED || listing.location?.equals(location.data)) continue;
      const placed = listing.locate({ id: listing.hostId, managesOrganisation: false }, location.data, zoneThere);
      if (placed.isFailure()) return placed;

      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }
    return Result.ok();
  }
}
