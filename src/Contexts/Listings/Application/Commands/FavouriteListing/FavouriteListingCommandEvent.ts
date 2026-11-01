import { CommandEvent } from '@Architecture/Domain';

/** Asks for a published listing to be saved to the signed-in account's favourites. */
export class FavouriteListingCommandEvent extends CommandEvent<{ listingId: string }> {}
