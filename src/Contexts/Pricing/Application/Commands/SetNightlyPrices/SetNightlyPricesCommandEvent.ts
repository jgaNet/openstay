import { CommandEvent } from '@Architecture/Domain';

export interface SetNightlyPricesPayload {
  listingId: string;
  prices: { date: string; nightlyPrice: number }[];
}

/** A signed-in host sets the price of many nights of a listing in one request, all or nothing (feature 45). */
export class SetNightlyPricesCommandEvent extends CommandEvent<SetNightlyPricesPayload> {}
