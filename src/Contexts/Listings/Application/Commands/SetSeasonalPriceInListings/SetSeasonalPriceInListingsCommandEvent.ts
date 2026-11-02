import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for each of the listings named to take a nightly price on each night from `from` up to `to` (not included). All or
 * nothing: when one listing refuses, none of them takes the season.
 */
export class SetSeasonalPriceInListingsCommandEvent extends CommandEvent<{
  listingIds: string[];
  from: string;
  to: string;
  nightlyPrice: number;
}> {}
