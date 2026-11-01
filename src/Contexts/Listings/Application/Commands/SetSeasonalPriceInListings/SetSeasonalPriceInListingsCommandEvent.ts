import { CommandEvent } from '@Architecture/Domain';

export interface SetSeasonalPriceInListingsPayload {
  listingIds: string[];
  from: string;
  to: string;
  nightlyPrice: number;
}

/** A signed-in host prices the same nights apart from the nightly price in several of their listings, all or none (ADR 26). */
export class SetSeasonalPriceInListingsCommandEvent extends CommandEvent<SetSeasonalPriceInListingsPayload> {}
