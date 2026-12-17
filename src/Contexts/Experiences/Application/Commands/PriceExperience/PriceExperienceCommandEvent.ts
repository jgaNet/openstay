import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for an experience's indicative price to be set: free, or per adult and optionally per child, in the minor unit of a currency.
 */
export class PriceExperienceCommandEvent extends CommandEvent<{
  experienceId: string;
  free: boolean;
  perAdult?: number | null;
  perChild?: number | null;
  currency?: string | null;
}> {}
