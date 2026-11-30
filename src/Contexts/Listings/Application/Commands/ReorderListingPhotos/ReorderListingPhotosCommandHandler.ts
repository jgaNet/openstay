import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { photoAnswer } from '@Contexts/Listings/Application/ListingPhotos';

import { ReorderListingPhotosCommandEvent } from './ReorderListingPhotosCommandEvent';

/**
 * The host, or a manager of its organisation, puts the photos of the listing in a new order, the first the cover (feature
 * listing-photos): the listing refuses an order that is not its photos, each once. The answer is the photos in their new order.
 */
export class ReorderListingPhotosCommandHandler extends CommandHandler<ReorderListingPhotosCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: ReorderListingPhotosCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const reordered = listing.reorderPhotos(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      payload.photoIds,
    );
    if (reordered.isFailure()) return reordered;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ photos: listing.photos.map(photoAnswer) });
  }
}
