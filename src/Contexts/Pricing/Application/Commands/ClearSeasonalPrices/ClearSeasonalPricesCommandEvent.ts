import { CommandEvent } from '@Architecture/Domain';

/** Asks for the nights from `from` up to `to` (not included) of the host's listing to go back to its nightly price. */
export class ClearSeasonalPricesCommandEvent extends CommandEvent<{ listingId: string; from: string; to: string }> {}
