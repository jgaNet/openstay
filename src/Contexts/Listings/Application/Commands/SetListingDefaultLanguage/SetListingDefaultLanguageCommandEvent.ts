import { CommandEvent } from '@Architecture/Domain';

/** Asks for another language to be the listing's default, one it has a text in: its host's to set, or a manager's. */
export class SetListingDefaultLanguageCommandEvent extends CommandEvent<{ listingId: string; language: string }> {}
