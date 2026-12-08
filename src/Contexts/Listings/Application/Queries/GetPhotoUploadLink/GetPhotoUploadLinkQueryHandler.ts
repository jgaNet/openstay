import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { PhotoUploadLinkExpired, PhotoUploadLinkNotFound } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { MAX_LISTING_PHOTOS } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/** What the upload page shows before the host picks their photos (ADR 129): which listing, how many more, until when. */
export interface PhotoUploadLinkView {
  title: string;
  status: 'open' | 'closed' | 'expired';
  photos: number;
  maxPhotos: number;
  expiresAt: string | null;
}

/**
 * The upload link as its page reads it, for whoever holds it (ADR 129): the listing's title, the photos it has and may still take,
 * and whether the link is open, closed (or replaced) or expired. A link no listing ever opened is `PhotoUploadLinkNotFound`.
 */
export class GetPhotoUploadLinkQueryHandler extends QueryHandler<
  IListingRepository,
  { secret: string },
  IResult<PhotoUploadLinkView>
> {
  constructor(
    listings: IListingRepository,
    private readonly clock: Clock,
  ) {
    super(listings);
  }

  async execute({ secret }: { secret: string }, _context: ExecutionContext): Promise<IResult<PhotoUploadLinkView>> {
    const listing = await this.queries.findByPhotoUploadLink(secret);
    if (!listing) return Result.fail(new PhotoUploadLinkNotFound());

    const open = listing.photoUploadLinkOpen(secret, this.clock());
    const status = open.isSuccess() ? 'open' : open.error instanceof PhotoUploadLinkExpired ? 'expired' : 'closed';
    return Result.ok({
      title: listing.description.value.title,
      status,
      photos: listing.photos.length,
      maxPhotos: MAX_LISTING_PHOTOS,
      expiresAt: open.isSuccess() ? open.data.expiresAt.toISOString() : null,
    });
  }
}
