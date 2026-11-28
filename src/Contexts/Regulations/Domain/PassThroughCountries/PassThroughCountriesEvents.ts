import { DomainEvent } from '@Architecture/Domain';

/**
 * An administrator set the countries where a card fee may be passed on to the traveller (feature 90). `countries` is the whole list now,
 * in alphabetical order; `at` is when it was set, in ISO 8601. The audit log's entry is the policy's, once per setting.
 */
export class PassThroughCountriesSetEvent extends DomainEvent<{
  countries: string[];
  adminId: string;
  at: string;
}> {}
