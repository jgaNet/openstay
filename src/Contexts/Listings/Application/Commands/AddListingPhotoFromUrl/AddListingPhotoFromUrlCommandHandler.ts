import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoFetcher } from '@Contexts/Listings/Application/Ports/IPhotoFetcher';
import { listingPages } from '@Contexts/Listings/Application/ListingPages';
import { withUploadPage } from '@Contexts/Listings/Application/PhotoExceptions';
import { photoAnswer, preparePhoto, removeOnRefusal } from '@Contexts/Listings/Application/ListingPhotos';

import { AddListingPhotoFromUrlCommandEvent } from './AddListingPhotoFromUrlCommandEvent';

/**
 * The host, or a manager of its organisation, adds a photo to the listing from an address (feature listing-photos): the assistant's
 * way. Port Ouvert fetches what the address holds through the port named for it, with its guards (https only, a public host, a short
 * deadline, 10 MB at most) — an address it may not fetch is `PhotoUrlNotAllowed`, one it cannot reach is `PhotoUnreachable` — and
 * the bytes then take the same way as the bytes the site sends: the listing reads the type from them and decides. An address it may
 * not fetch or cannot reach names the page where the host uploads the photo from their device instead. The answer is the photo as
 * it is kept.
 */
export class AddListingPhotoFromUrlCommandHandler extends CommandHandler<AddListingPhotoFromUrlCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
    private readonly files: IListingPhotoFiles,
    private readonly fetcher: IPhotoFetcher,
    private readonly clock: Clock,
    private readonly site: string,
  ) {
    super();
  }

  async execute({ payload }: AddListingPhotoFromUrlCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const fetched = await this.fetcher.fetch(payload.url);
    if (fetched.isFailure())
      return Result.fail(withUploadPage(fetched.error, listingPages(this.site, payload.listingId).photos));

    const prepared = await preparePhoto(
      { listingId: payload.listingId, name: fetched.data.name, bytes: fetched.data.bytes },
      by.data,
      { listings: this.listings, collaborators: this.collaborators, files: this.files },
    );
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
