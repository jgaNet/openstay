import { CommandEvent } from '@Architecture/Domain';

/** A host places one of its listings on the map, at a latitude and a longitude in degrees. */
export class LocateListingCommandEvent extends CommandEvent<{ id: string; latitude: number; longitude: number }> {}
