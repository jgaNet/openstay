import { CommandEvent } from '@Architecture/Domain';

export interface SetSeasonalPricePayload {
  listingId: string;
  from: string;
  to: string;
  nightlyPrice: number;
}

/** A signed-in host prices a range of nights of one of their listings apart from its nightly price. */
export class SetSeasonalPriceCommandEvent extends CommandEvent<SetSeasonalPricePayload> {}
