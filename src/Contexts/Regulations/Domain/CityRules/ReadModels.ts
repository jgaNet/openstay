/**
 * A city's registration rule as Regulations answers it to any context that asks (feature 79, ADR 81): whether a listing there must show
 * the number the town hall gave it, and the pattern that number must match (`null` when none is set). A city with no rule reads
 * `{ required: false, pattern: null }`. Listings reads it through its port `CityRegistrations`, answered by an adapter over this read model.
 */
export interface CityRegistrationRule {
  required: boolean;
  pattern: string | null;
}
