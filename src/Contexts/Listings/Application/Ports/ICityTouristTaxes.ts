/**
 * A city's tourist tax rule as Regulations answers it, as a listing shows it (feature 91, ADR 90): `per-guest-night` with its `amount`, or
 * `percent` with its `percent` and `capPerGuestNight`; `childrenUnder` is the age below which children are exempt, `null` when nobody is.
 */
export type CityTouristTaxRead =
  | { kind: 'per-guest-night'; amount: number; childrenUnder: number | null }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; childrenUnder: number | null };

/**
 * The tourist tax rules a city has, as an administrator sets them, each from the day it starts (feature 91, ADR 90; feature 92, ADR 91):
 * Regulations' business. A listing shows the rule in force today when it is read, and asks in its own words; an adapter over Regulations'
 * read model answers, and nothing is kept.
 */
export interface ICityTouristTaxes {
  /** The rule in force on a day in the city of a listing (the one with the latest start on or before it), or `null` while none is. */
  ruleOn(city: string, day: string): Promise<CityTouristTaxRead | null>;
}
