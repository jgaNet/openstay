import { CommandEvent } from '@Architecture/Domain';

/** A host blocks the nights from `from` up to the night before `to`, for one of its listings. */
export class BlockNightsCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
