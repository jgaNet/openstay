import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** Only a published listing can be saved to favourites. */
export class ListingNotSaveable extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'ListingNotSaveable',
      message: 'Only a published listing can be saved to favourites',
      context: { listingId },
    });
  }
}
