import { Exception } from '@Architecture/Domain';

import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** Only a published listing can be saved: a draft, a suspended or an archived one cannot be, nor one that is not there. */
export class ListingNotPublished extends Exception {
  constructor(listingId: string, status: ListingStatus) {
    super({
      service: 'Listings',
      type: 'ListingNotPublished',
      message: 'Only a published listing can be saved to favourites',
      context: { listingId, status },
    });
  }
}
