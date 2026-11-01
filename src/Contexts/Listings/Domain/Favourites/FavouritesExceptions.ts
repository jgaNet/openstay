import { Exception } from '@Architecture/Domain';

export class ListingNotSaveable extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'ListingNotSaveable',
      message: 'Only a published listing can be saved to favourites',
    });
  }
}
