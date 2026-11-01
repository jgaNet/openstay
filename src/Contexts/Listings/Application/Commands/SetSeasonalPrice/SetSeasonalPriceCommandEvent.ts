import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take a nightly price on each night from `from` up to `to` (not included). */
export class SetSeasonalPriceCommandEvent extends CommandEvent<{
  listingId: string;
  from: string;
  to: string;
  nightlyPrice: number;
}> {}
