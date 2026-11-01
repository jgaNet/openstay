import { CommandEvent } from '@Architecture/Domain';

export interface BlockNightsInListingsPayload {
  listingIds: string[];
  from: string;
  to: string;
}

/** A signed-in host blocks the same nights in several of their listings: all of them change, or none does (ADR 26). */
export class BlockNightsInListingsCommandEvent extends CommandEvent<BlockNightsInListingsPayload> {}
