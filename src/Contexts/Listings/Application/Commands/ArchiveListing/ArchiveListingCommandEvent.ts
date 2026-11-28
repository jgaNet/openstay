import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be archived. */
export class ArchiveListingCommandEvent extends CommandEvent<{ listingId: string }> {}
