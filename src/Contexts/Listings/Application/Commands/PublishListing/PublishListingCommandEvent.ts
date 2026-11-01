import { CommandEvent } from '@Architecture/Domain';

/** The host publishes a draft, or a suspended listing again. */
export class PublishListingCommandEvent extends CommandEvent<{ listingId: string }> {}
