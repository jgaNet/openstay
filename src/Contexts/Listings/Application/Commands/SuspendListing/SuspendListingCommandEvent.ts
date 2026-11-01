import { CommandEvent } from '@Architecture/Domain';

import { ListingActionPayload } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';

/** A signed-in host suspends a published listing: nobody can book it until it is published again. */
export class SuspendListingCommandEvent extends CommandEvent<ListingActionPayload> {}
