import { CommandEvent } from '@Architecture/Domain';

/** Asks for a listing's title and description to be written in a language: its host's to write, or a manager's. */
export class TranslateListingCommandEvent extends CommandEvent<{
  listingId: string;
  language: string;
  title: string;
  description: string;
}> {}
