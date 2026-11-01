import { CommandEvent } from '@Architecture/Domain';

export interface UnblockNightsPayload {
  listingId: string;
  from: string;
  to: string;
}

/** A signed-in host unblocks the nights from `from` up to the night before `to` of one of their listings. */
export class UnblockNightsCommandEvent extends CommandEvent<UnblockNightsPayload> {}
