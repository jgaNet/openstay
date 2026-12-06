import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IAddressGeocoder } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { LocateListingCommandEvent } from './LocateListingCommandEvent';

/**
 * Places the host's listing on the map, when its host asks and it is not archived: at the point the geocoder finds for its address,
 * in the listing's country, or at the latitude and the longitude given. The point is the listing's to validate either way.
 */
export class LocateListingCommandHandler extends CommandHandler<LocateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly geocoder: IAddressGeocoder,
  ) {
    super();
  }

  async execute({ payload }: LocateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    let point: { latitude: unknown; longitude: unknown } = { latitude: payload.latitude, longitude: payload.longitude };
    if (typeof payload.address === 'string') {
      const found = await this.geocoder.locate(payload.address, listing.country.code);
      if (found.isFailure()) return found;
      point = found.data;
    }
    const location = Location.create(point);
    if (location.isFailure()) return location;

    const placed = listing.locate(await callerOf(listing.organisationId, by.data, this.collaborators), location.data);
    if (placed.isFailure()) return placed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
