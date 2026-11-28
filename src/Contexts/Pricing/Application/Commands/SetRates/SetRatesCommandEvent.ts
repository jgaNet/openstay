import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the exchange rates to be set: the base, which is `EUR`, and how much of GBP, CHF and JPY one euro buys, each a number above
 * 0 with at most six decimals, any of them left out. Only an administrator sets them; setting them again replaces every rate (feature 88).
 */
export class SetRatesCommandEvent extends CommandEvent<{
  base: unknown;
  rates: Record<string, unknown>;
}> {}
