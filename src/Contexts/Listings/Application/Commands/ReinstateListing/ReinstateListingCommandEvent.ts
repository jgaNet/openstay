import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing an upheld report suspended to be published again, with the note of the administrator who reinstates it. */
export class ReinstateListingCommandEvent extends CommandEvent<{ listingId: string; note: string }> {}
