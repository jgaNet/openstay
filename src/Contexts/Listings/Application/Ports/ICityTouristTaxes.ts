/**
 * A city's tourist tax rule as Regulations answers it, as a listing shows it (feature 91, ADR 90): `per-guest-night` with its `amount`, or
 * `percent` with its `percent` and `capPerGuestNight`; `childrenUnder` is the age below which children are exempt, `null` when nobody is.
 */
export type CityTouristTaxRead =
  | { kind: 'per-guest-night'; amount: number; childrenUnder: number | null }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; childrenUnder: number | null };

/**
 * The tourist tax rule a city has, as an administrator sets it (feature 91, ADR 90): Regulations' business. A listing shows it when it is read,
 * and asks in its own words; an adapter over Regulations' read model answers, and nothing is kept.
 */
export interface ICityTouristTaxes {
  /** The rule of the city of a listing, or `null` while none is set. */
  ruleOf(city: string): Promise<CityTouristTaxRead | null>;
}
