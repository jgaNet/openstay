import { CommandEvent } from '@Architecture/Domain';

/** A signed-in account removes a listing from its favourites. */
export class UnfavouriteListingCommandEvent extends CommandEvent<{ id: string }> {}
