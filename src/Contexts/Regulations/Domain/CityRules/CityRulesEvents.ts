import { DomainEvent } from '@Architecture/Domain';

import { CityTouristTaxRule } from './ReadModels';

/**
 * An administrator set a city's registration rule (feature 79): whether a listing there must show a registration number, and the pattern it
 * must match (`null` when none). `city` is the city's name in lower case; `at` is when the rule was set, in ISO 8601. The audit log's
 * entry is the policy's, once per setting.
 */
export class CityRegistrationSetEvent extends DomainEvent<{
  city: string;
  required: boolean;
  pattern: string | null;
  adminId: string;
  at: string;
}> {}

/**
 * An administrator set a city's tourist tax rule (feature 91, ADR 90): `rule` is the rule as it now stands, in the form the city's read model
 * answers it. `city` is the city's name in lower case; `at` is when the rule was set, in ISO 8601. The audit log's entry is the policy's.
 */
export class CityTouristTaxSetEvent extends DomainEvent<{
  city: string;
  rule: CityTouristTaxRule;
  adminId: string;
  at: string;
}> {}
