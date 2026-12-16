import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { TooManyPhotos } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { MAX_LISTING_PHOTOS } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoFetcher } from '@Contexts/Listings/Application/Ports/IPhotoFetcher';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { listingPages } from '@Contexts/Listings/Application/ListingPages';
import { withUploadPage } from '@Contexts/Listings/Application/PhotoExceptions';
import {
  keepPhoto,
  listingTakingPhotos,
  normalisedPhoto,
  photoAnswer,
  removeOnRefusal,
} from '@Contexts/Listings/Application/ListingPhotos';

import { AddListingPhotoFromUrlCommandEvent } from './AddListingPhotoFromUrlCommandEvent';

/**
 * The host, or a manager of its organisation, adds a photo to the listing from an address (feature listing-photos): the assistant's
 * way. Who acts and whether the listing takes another photo are decided first (ADR 157): an address is fetched for a caller who may
 * add the photo, and never for another. Akoste then fetches what the address holds through the port named for it, with its guards
 * (https only, a public host, a short deadline, 10 MB at most) — an address it may not fetch is `PhotoUrlNotAllowed`, one it cannot
 * reach is `PhotoUnreachable` — and the bytes then take the same way as the bytes the site sends: the listing reads the type from
 * them, the photo is normalised (upright, its metadata stripped), and the listing decides. An address it may not fetch or cannot reach
 * names the page where the host uploads the photo from their device instead. The answer is the photo as it is kept.
 */
export class AddListingPhotoFromUrlCommandHandler extends CommandHandler<AddListingPhotoFromUrlCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly files: IListingPhotoFiles,
    private readonly fetcher: IPhotoFetcher,
    private readonly normaliser: IPhotoNormaliser,
    private readonly clock: Clock,
    private readonly site: string,
  ) {
    super();
  }

  async execute({ payload }: AddListingPhotoFromUrlCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const taking = await listingTakingPhotos(payload.listingId, by.data, {
      listings: this.listings,
      collaborators: this.collaborators,
    });
    if (taking.isFailure()) return taking;
    const { listing, caller, room } = taking.data;
    if (room === 0) return Result.fail(new TooManyPhotos(MAX_LISTING_PHOTOS));

    const fetched = await this.fetcher.fetch(payload.url);
    if (fetched.isFailure())
      return Result.fail(withUploadPage(fetched.error, listingPages(this.site, payload.listingId).photos));

    const photo = await normalisedPhoto(fetched.data.name, fetched.data.bytes, this.normaliser);
    if (photo.isFailure()) return photo;
    const object = await keepPhoto(listing, photo.data, this.files);
    if (object.isFailure()) return object;

    const added = await removeOnRefusal(
      listing.addPhoto(caller, photo.data.file, object.data, this.clock()),
      object.data,
      this.files,
    );
    if (added.isFailure()) return added;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok(photoAnswer(added.data));
  }
}
