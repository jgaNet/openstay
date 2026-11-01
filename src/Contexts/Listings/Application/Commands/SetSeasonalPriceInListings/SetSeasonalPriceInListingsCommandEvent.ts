import { CommandEvent } from '@Architecture/Domain';

/**
 * A host sets a nightly price for a range of nights in each of the listings named, all or nothing: from a day, up to the
 * night before another. A listing the caller does not host, or that is archived, refuses the whole command.
 */
export class SetSeasonalPriceInListingsCommandEvent extends CommandEvent<{
  listingIds: string[];
  from: string;
  to: string;
  nightlyPrice: number;
}> {}
