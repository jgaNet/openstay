import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Location } from '@Contexts/Listings/Domain/Listing/Location';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { LocateListingCommandEvent } from './LocateListingCommandEvent';

/** Places the host's listing on the map, when its host asks and it is not archived. */
export class LocateListingCommandHandler extends CommandHandler<LocateListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: LocateListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const location = Location.create({ latitude: payload.latitude, longitude: payload.longitude });
    if (location.isFailure()) return location;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const placed = listing.locate(await callerOf(listing.organisationId, by.data, this.collaborators), location.data);
    if (placed.isFailure()) return placed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
