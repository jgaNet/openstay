import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IAddressGeocoder } from '@Contexts/Listings/Application/Ports/IAddressGeocoder';
import { ITimeZoneLocator } from '@Contexts/Listings/Application/Ports/ITimeZoneLocator';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { LocateListingCommandEvent } from './LocateListingCommandEvent';

/**
 * Places the host's listing on the map, when its host asks and it is not archived: at the point the geocoder finds for its address,
 * in the listing's country, with the postal code it names there, or at the latitude and the longitude given, with the postal code
 * given if one is. The point is the listing's to validate either way; the time
 * zone `zones` finds there is the one the listing reads its times in, unless its host side set one (feature arrival-held-payout).
 */
export class LocateListingCommandHandler extends CommandHandler<LocateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly geocoder: IAddressGeocoder,
    private readonly zones: ITimeZoneLocator,
  ) {
    super();
  }

  async execute({ payload }: LocateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    let point: { latitude: unknown; longitude: unknown; postalCode?: unknown } = {
      latitude: payload.latitude,
      longitude: payload.longitude,
      postalCode: payload.postalCode,
    };
    if (typeof payload.address === 'string') {
      const found = await this.geocoder.locate(payload.address, listing.country.code);
      if (found.isFailure()) return found;
      point = found.data;
    }
    const location = Location.create(point);
    if (location.isFailure()) return location;

    const { latitude, longitude } = location.data.value;
    const zoneThere = await this.zones.zoneAt(latitude, longitude);
    const placed = listing.locate(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      location.data,
      zoneThere,
    );
    if (placed.isFailure()) return placed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
