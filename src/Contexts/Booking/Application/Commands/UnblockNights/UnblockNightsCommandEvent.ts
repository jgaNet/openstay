import { CommandEvent } from '@Architecture/Domain';

/** A host frees the nights from `from` up to the night before `to`, for one of its listings. */
export class UnblockNightsCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
