import { CommandEvent } from '@Architecture/Domain';

import { TouristTaxInput } from '@Contexts/Regulations/Domain/CityRules/TouristTaxRule';

/**
 * Asks for a city's tourist tax rule to be set: `per-guest-night` with an `amount`, or `percent` with a `percent` and a `capPerGuestNight`,
 * and `childrenUnder` when children are exempt. Only an administrator sets it; setting it again replaces the rule (feature 91, ADR 90).
 */
export class SetCityTouristTaxCommandEvent extends CommandEvent<TouristTaxInput & { city: string }> {}
