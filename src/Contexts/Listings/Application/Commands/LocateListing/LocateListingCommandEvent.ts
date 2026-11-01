import { CommandEvent } from '@Architecture/Domain';

export interface LocateListingPayload {
  listingId: string;
  latitude: number;
  longitude: number;
}

/** A signed-in host places one of their listings on the map. */
export class LocateListingCommandEvent extends CommandEvent<LocateListingPayload> {}
