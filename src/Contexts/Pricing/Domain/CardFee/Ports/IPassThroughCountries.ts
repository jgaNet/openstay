/**
 * Whether the law of a country lets a merchant pass the provider's card fee on, as an administrator says it (feature 90, ADR 89).
 * Regulations holds the list; Pricing asks in its own words, and an adapter over Regulations' read model answers. Nothing is kept.
 */
export interface IPassThroughCountries {
  /** Whether `country` (ISO 3166-1 alpha-2, in capitals) is on the administrator's list now. The list is empty until it is set. */
  isPassedOn(country: string): Promise<boolean>;
}
