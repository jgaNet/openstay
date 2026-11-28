import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be published. */
export class PublishListingCommandEvent extends CommandEvent<{ listingId: string }> {}
