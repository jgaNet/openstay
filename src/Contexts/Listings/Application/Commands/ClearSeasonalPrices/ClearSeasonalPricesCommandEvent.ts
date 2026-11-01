import { CommandEvent } from '@Architecture/Domain';

/** A host clears a range of nights of one of its listings: those nights go back to the listing's nightly price. */
export class ClearSeasonalPricesCommandEvent extends CommandEvent<{ id: string; from: string; to: string }> {}
