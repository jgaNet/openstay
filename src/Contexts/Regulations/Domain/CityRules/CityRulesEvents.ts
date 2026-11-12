import { DomainEvent } from '@Architecture/Domain';

/**
 * An administrator set a city's registration rule (feature 79): whether a listing there must show a registration number, and the pattern
 * it must match (`null` when none). `city` is the city's name in lower case; `at` is when the rule was set, in ISO 8601. The audit log's
 * entry is the policy's, once per setting.
 */
export class CityRegistrationSetEvent extends DomainEvent<{
  city: string;
  required: boolean;
  pattern: string | null;
  adminId: string;
  at: string;
}> {}
