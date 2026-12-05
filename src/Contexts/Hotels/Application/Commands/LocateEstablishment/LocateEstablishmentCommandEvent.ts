import { CommandEvent } from '@Architecture/Domain';

/** Asks for an establishment to be placed on the map at this latitude and longitude, in degrees, and every unit of it with it. */
export class LocateEstablishmentCommandEvent extends CommandEvent<{
  establishmentId: string;
  latitude: number;
  longitude: number;
}> {}
