import { CommandEvent } from '@Architecture/Domain';

/**
 * A host blocks the nights from `from` up to the night before `to`, in each of the listings named, all or nothing.
 * A listing the caller does not host, or cannot take the change, refuses the whole command.
 */
export class BlockNightsInListingsCommandEvent extends CommandEvent<{
  listingIds: string[];
  from: string;
  to: string;
}> {}
