import { CommandEvent } from '@Architecture/Domain';

/** A host, or a manager of its organisation, sets the nightly price of many nights of a listing, all or nothing. */
export class SetNightlyPricesCommandEvent extends CommandEvent<{
  id: string;
  prices: { date: string; nightlyPrice: number }[];
}> {}
