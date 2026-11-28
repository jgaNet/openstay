import { CommandEvent } from '@Architecture/Domain';

import { TouristTaxInput } from '@Contexts/Regulations/Domain/CityRules/TouristTaxRule';

/**
 * Asks for a city's tourist tax rule to be set: `per-guest-night` with an `amount`, or `percent` with a `percent` and a `capPerGuestNight`,
 * and `childrenUnder` when children are exempt. It starts on the day `from` (today when not given). Only an administrator sets it; setting
 * it again from the same day replaces that rule (feature 91, ADR 90; feature 92, ADR 91).
 */
export class SetCityTouristTaxCommandEvent extends CommandEvent<TouristTaxInput & { city: string }> {}
