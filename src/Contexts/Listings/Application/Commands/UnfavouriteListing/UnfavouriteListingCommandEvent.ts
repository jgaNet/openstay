import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing to be removed from the signed-in account's favourites. */
export class UnfavouriteListingCommandEvent extends CommandEvent<{ listingId: string }> {}
