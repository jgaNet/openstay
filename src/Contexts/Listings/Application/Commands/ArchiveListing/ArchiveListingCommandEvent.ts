import { CommandEvent } from '@Architecture/Domain';

/** A host archives a listing, from any state: it changes no more. */
export class ArchiveListingCommandEvent extends CommandEvent<{ id: string }> {}
