import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be placed at its address, or at this latitude and longitude, in degrees. */
export class LocateListingCommandEvent extends CommandEvent<{
  listingId: string;
  /** The address, as the host wrote it: placed by the geocoder, in the listing's country. Given, the coordinates are not read. */
  address?: string;
  latitude?: number;
  longitude?: number;
}> {}
