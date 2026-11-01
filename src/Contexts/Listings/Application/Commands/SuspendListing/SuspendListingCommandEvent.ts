import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be suspended. */
export class SuspendListingCommandEvent extends CommandEvent<{ listingId: string }> {}
