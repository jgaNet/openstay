import { CommandEvent } from '@Architecture/Domain';

/** Asks for the same season on each of the host's listings named: from `from` up to `to` (not included), at `nightlyPrice`. */
export class SetSeasonalPriceInListingsCommandEvent extends CommandEvent<{
  listingIds: string[];
  from: string;
  to: string;
  nightlyPrice: number;
}> {}
