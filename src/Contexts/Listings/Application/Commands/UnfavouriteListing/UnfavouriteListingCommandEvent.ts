import { CommandEvent } from '@Architecture/Domain';

import { ListingActionPayload } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';

/** A signed-in traveller removes a listing from their favourites. Removing one not saved changes nothing. */
export class UnfavouriteListingCommandEvent extends CommandEvent<ListingActionPayload> {}
