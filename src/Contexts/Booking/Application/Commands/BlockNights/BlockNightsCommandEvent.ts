import { CommandEvent } from '@Architecture/Domain';

/** Asks for the nights from `from` up to the night before `to` to be blocked: nobody may book them. */
export class BlockNightsCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
