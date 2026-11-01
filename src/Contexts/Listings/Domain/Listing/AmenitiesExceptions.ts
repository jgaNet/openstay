import { Exception } from '@Architecture/Domain';

const SERVICE = 'Listings';

/** An amenity is one of the names the application offers. */
export class AmenityUnknown extends Exception {
  constructor({ amenity }: { amenity: string }) {
    super({
      service: SERVICE,
      type: 'AmenityUnknown',
      message: 'An amenity is one of the list the application offers',
      context: { amenity },
    });
  }
}

/** An amenity is named once in a listing's list. */
export class AmenityRepeated extends Exception {
  constructor({ amenity }: { amenity: string }) {
    super({
      service: SERVICE,
      type: 'AmenityRepeated',
      message: 'An amenity is named once in a listing',
      context: { amenity },
    });
  }
}
