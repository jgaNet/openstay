import { DomainEvent } from '@Architecture/Domain';

import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';

/**
 * An administrator set the exchange rates (feature 88, ADR 87): how much of GBP, CHF and JPY one euro buys, in millionths. Setting them
 * replaces every rate; a currency left out has none. `at` is when they were set, in ISO 8601. The audit log's entry is the policy's,
 * once per setting.
 */
export class RatesSetEvent extends DomainEvent<{
  rates: ExchangeRateTable;
  adminId: string;
  at: string;
}> {}
