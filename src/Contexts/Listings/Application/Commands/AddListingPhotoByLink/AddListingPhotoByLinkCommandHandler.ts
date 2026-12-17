import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { PhotoUploadLinkNotFound } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { keepPhoto, normalisedPhoto, photoAnswer, removeOnRefusal } from '@Contexts/Listings/Application/ListingPhotos';

import { AddListingPhotoByLinkCommandEvent } from './AddListingPhotoByLinkCommandEvent';

/**
 * Whoever holds a listing's upload link adds a photo from their device, without signing in (ADR 130): the link is the proof. The
 * file is checked first, the link next (one no listing ever opened is `PhotoUploadLinkNotFound`; the listing refuses one closed,
 * replaced or expired), then the photo is normalised — upright, its metadata stripped, its GPS position with it (ADR 157) — the bytes
 * kept go to the object store and the listing takes the photo as it takes the host's; a refusal
 * after that removes the object again. The answer is the photo as it is kept.
 */
export class AddListingPhotoByLinkCommandHandler extends CommandHandler<AddListingPhotoByLinkCommandEvent> {
  /** The link carries its own proof: nobody signs in to send through it (API-CALLER-AT-TRANSPORT). */
  static readonly anonymous = true;

  constructor(
    private readonly listings: IListingRepository,
    private readonly files: IListingPhotoFiles,
    private readonly normaliser: IPhotoNormaliser,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AddListingPhotoByLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const file = ListingPhotoFile.create(payload.name, payload.bytes);
    if (file.isFailure()) return file;

    const listing = await this.listings.findByPhotoUploadLink(payload.secret);
    if (!listing) return Result.fail(new PhotoUploadLinkNotFound());
    const now = this.clock();
    const open = listing.photoUploadLinkOpen(payload.secret, now);
    if (open.isFailure()) return open;

    const photo = await normalisedPhoto(payload.name, payload.bytes, this.normaliser);
    if (photo.isFailure()) return photo;
    const kept = await keepPhoto(listing, photo.data, this.files);
    if (kept.isFailure()) return kept;
    const object = kept.data;

    const added = await removeOnRefusal(
      listing.addPhotoByLink(payload.secret, photo.data.file, object, now),
      object,
      this.files,
    );
    if (added.isFailure()) return added;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok(photoAnswer(added.data));
  }
}
