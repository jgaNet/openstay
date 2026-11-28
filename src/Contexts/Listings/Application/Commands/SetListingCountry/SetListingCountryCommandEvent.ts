import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing to be placed in this country, by its ISO 3166-1 alpha-2 code: its host's to set, or a manager's. */
export class SetListingCountryCommandEvent extends CommandEvent<{ listingId: string; country: string }> {}
