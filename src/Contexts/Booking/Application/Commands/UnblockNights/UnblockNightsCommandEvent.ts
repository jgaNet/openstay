import { CommandEvent } from '@Architecture/Domain';

/** Asks for the nights from `from` up to the night before `to` to be freed again. */
export class UnblockNightsCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
