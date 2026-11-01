import { CommandEvent } from '@Architecture/Domain';

/** A signed-in account saves a published listing to its favourites. */
export class FavouriteListingCommandEvent extends CommandEvent<{ id: string }> {}
