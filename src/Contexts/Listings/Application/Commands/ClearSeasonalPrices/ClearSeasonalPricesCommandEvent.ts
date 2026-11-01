import { CommandEvent } from '@Architecture/Domain';

export interface ClearSeasonalPricesPayload {
  listingId: string;
  from: string;
  to: string;
}

/** A signed-in host gives a range of nights of one of their listings back to its nightly price. */
export class ClearSeasonalPricesCommandEvent extends CommandEvent<ClearSeasonalPricesPayload> {}
