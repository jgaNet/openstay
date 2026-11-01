import { CommandEvent } from '@Architecture/Domain';

import { ListingActionPayload } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';

/** A signed-in host archives a listing from any state; an archived listing changes no more. */
export class ArchiveListingCommandEvent extends CommandEvent<ListingActionPayload> {}
