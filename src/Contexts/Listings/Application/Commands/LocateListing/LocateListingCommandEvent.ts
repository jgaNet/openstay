import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be placed at this latitude and longitude, in degrees. */
export class LocateListingCommandEvent extends CommandEvent<{
  listingId: string;
  latitude: number;
  longitude: number;
}> {}
