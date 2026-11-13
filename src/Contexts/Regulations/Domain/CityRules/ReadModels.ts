/**
 * A city's registration rule as Regulations answers it to any context that asks (feature 79, ADR 81): whether a listing there must show
 * the number the town hall gave it, and the pattern that number must match (`null` when none is set). A city with no rule reads
 * `{ required: false, pattern: null }`. Listings reads it through its port `CityRegistrations`, answered by an adapter over this read model.
 */
export interface CityRegistrationRule {
  required: boolean;
  pattern: string | null;
}

/**
 * A city's tourist tax rule as Regulations answers it (feature 91, ADR 90): `per-guest-night` charges `amount` cents per guest and night;
 * `percent` charges `percent` of each night's price per guest, at most `capPerGuestNight` cents per guest and night. `childrenUnder` is the
 * age below which children are exempt, or `null` when nobody is. Pricing reads it through its port `ICityTouristTaxes`, and Listings through
 * its own port of the same name, both answered by adapters over this read model.
 */
export type CityTouristTaxRule =
  | { kind: 'per-guest-night'; amount: number; childrenUnder: number | null }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; childrenUnder: number | null };

/**
 * A city's tourist tax rule with the day it starts on (feature 92, ADR 91): `from` is the first night it taxes, `YYYY-MM-DD`. A city has
 * several, one per day; each night is taxed by the one with the latest `from` on or before it. Read by administrators, and by Pricing and
 * Listings through their ports, answered from the rows of the city's rules.
 */
export type DatedCityTouristTaxRule = CityTouristTaxRule & { from: string };
