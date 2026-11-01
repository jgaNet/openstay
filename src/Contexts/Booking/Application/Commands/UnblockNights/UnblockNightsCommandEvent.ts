import { CommandEvent } from '@Architecture/Domain';

/** The host frees the blocked nights from `from` to the night before `to`. */
export class UnblockNightsCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
