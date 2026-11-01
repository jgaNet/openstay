import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to offer exactly these amenities, in this order: the set replaces the one before. */
export class DeclareAmenitiesCommandEvent extends CommandEvent<{ listingId: string; amenities: string[] }> {}
