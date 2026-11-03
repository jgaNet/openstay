import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to take the nightly price given for each night named, all or nothing. */
export class SetNightlyPricesCommandEvent extends CommandEvent<{
  listingId: string;
  prices: { date: string; nightlyPrice: number }[];
}> {}
