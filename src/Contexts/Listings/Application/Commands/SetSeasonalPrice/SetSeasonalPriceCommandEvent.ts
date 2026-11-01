import { CommandEvent } from '@Architecture/Domain';

/** A host sets a nightly price for a range of nights of one of its listings: from a day, up to the night before another. */
export class SetSeasonalPriceCommandEvent extends CommandEvent<{
  id: string;
  from: string;
  to: string;
  nightlyPrice: number;
}> {}
