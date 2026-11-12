import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a city's registration rule to be set: whether a listing there must show a registration number, and the pattern it must match
 * (`null` when none). Only an administrator sets it; setting it again replaces the rule (feature 79).
 */
export class SetCityRegistrationCommandEvent extends CommandEvent<{
  city: string;
  required: boolean;
  pattern: string | null;
}> {}
