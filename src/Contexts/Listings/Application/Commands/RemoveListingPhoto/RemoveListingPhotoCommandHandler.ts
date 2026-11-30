import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';
import { photoAnswer } from '@Contexts/Listings/Application/ListingPhotos';

import { RemoveListingPhotoCommandEvent } from './RemoveListingPhotoCommandEvent';

/**
 * The host, or a manager of its organisation, removes a photo from the listing (feature listing-photos). The listing records the fact
 * with the object's key; the object itself is removed from the store by the reaction, once the fact is durable (ADR 108). The answer
 * is the photos left, in order.
 */
export class RemoveListingPhotoCommandHandler extends CommandHandler<RemoveListingPhotoCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: RemoveListingPhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const removed = listing.removePhoto(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      payload.photoId,
    );
    if (removed.isFailure()) return removed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ photos: listing.photos.map(photoAnswer) });
  }
}
