import { CommandEvent } from '@Architecture/Domain';

/** The host archives a listing, for good. */
export class ArchiveListingCommandEvent extends CommandEvent<{ listingId: string }> {}
