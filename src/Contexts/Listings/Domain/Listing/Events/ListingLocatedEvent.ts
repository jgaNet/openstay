import { DomainEvent } from '@Architecture/Domain';

/** A host placed a listing on the map: its latitude and longitude, in degrees. */
export class ListingLocatedEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  latitude: number;
  longitude: number;
}> {}
