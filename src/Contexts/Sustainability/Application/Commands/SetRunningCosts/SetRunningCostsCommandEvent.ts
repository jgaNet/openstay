import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a month's running costs to be entered: what running Port Ouvert cost in the month (YYYY-MM), in cents, everything but the provider's
 * fees (feature 82). Only an administrator enters them; entering them again replaces the month's.
 */
export class SetRunningCostsCommandEvent extends CommandEvent<{ month: string; amount: number }> {}
