import { CommandEvent } from '@Architecture/Domain';

/** The host suspends a published listing: nobody may book it meanwhile. */
export class SuspendListingCommandEvent extends CommandEvent<{ listingId: string }> {}
