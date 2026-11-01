import { CommandEvent } from '@Architecture/Domain';

/** The host blocks the nights from `from` to the night before `to`: nobody can book them. */
export class BlockNightsCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
