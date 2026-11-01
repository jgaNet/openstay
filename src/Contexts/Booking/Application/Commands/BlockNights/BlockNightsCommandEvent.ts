import { CommandEvent } from '@Architecture/Domain';

export interface BlockNightsPayload {
  listingId: string;
  from: string;
  to: string;
}

/** A signed-in host blocks the nights from `from` up to the night before `to` of one of their listings. */
export class BlockNightsCommandEvent extends CommandEvent<BlockNightsPayload> {}
