import { CommandEvent } from '@Architecture/Domain';

export interface DeclareAmenitiesPayload {
  listingId: string;
  amenities: string[];
}

/** A signed-in host declares the amenities of one of their listings: the whole set, from the list the domain allows. */
export class DeclareAmenitiesCommandEvent extends CommandEvent<DeclareAmenitiesPayload> {}
