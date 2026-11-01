import { CommandEvent } from '@Architecture/Domain';

/** A host declares the amenities of one of its listings: the whole set, replacing the one before. */
export class DeclareAmenitiesCommandEvent extends CommandEvent<{ id: string; amenities: string[] }> {}
