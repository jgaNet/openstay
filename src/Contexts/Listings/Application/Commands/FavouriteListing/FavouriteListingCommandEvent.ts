import { CommandEvent } from '@Architecture/Domain';

import { ListingActionPayload } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';

/** A signed-in traveller saves a published listing to their favourites. Saving one already saved changes nothing. */
export class FavouriteListingCommandEvent extends CommandEvent<ListingActionPayload> {}
