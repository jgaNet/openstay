import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the nights from `from` up to the night before `to` to be blocked in each of the listings named: nobody may
 * book them. All or nothing: when one listing refuses, none of them changes.
 */
export class BlockNightsInListingsCommandEvent extends CommandEvent<{
  listingIds: string[];
  from: string;
  to: string;
}> {}
