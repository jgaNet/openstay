import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { photoAnswer, preparePhoto, removeOnRefusal } from '@Contexts/Listings/Application/ListingPhotos';

import { AddListingPhotoCommandEvent } from './AddListingPhotoCommandEvent';

/**
 * The host, or a manager of its organisation, adds a photo to the listing from its bytes (feature listing-photos): the site's way, and
 * the assistant's for an image small enough to carry. The listing checks who adds it and the file, the photo is normalised — upright,
 * its metadata stripped, its GPS position with it (ADR 157) — the bytes kept go to the object store in the command's transaction, and
 * the answer is the photo as it is kept: its id, its public address, its type, its size and the time.
 */
export class AddListingPhotoCommandHandler extends CommandHandler<AddListingPhotoCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly files: IListingPhotoFiles,
    private readonly normaliser: IPhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AddListingPhotoCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const prepared = await preparePhoto(payload, by.data, {
      listings: this.listings,
      collaborators: this.collaborators,
      files: this.files,
      normaliser: this.normaliser,
    });
    if (prepared.isFailure()) return prepared;
    const { listing, caller, file, object } = prepared.data;

    const added = await removeOnRefusal(listing.addPhoto(caller, file, object, this.clock()), object, this.files);
    if (added.isFailure()) return added;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok(photoAnswer(added.data));
  }
}
