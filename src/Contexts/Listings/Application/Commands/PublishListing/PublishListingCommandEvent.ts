import { CommandEvent } from '@Architecture/Domain';

export interface ListingActionPayload {
  listingId: string;
}

/** A signed-in host publishes a draft, or publishes again a suspended listing. */
export class PublishListingCommandEvent extends CommandEvent<ListingActionPayload> {}
