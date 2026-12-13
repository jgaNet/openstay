import { DomainEvent } from '@Architecture/Domain';

/**
 * An administrator entered what running Port Ouvert cost in a month (feature 82): `month` is YYYY-MM, `amount` the cents entered, and `at` when
 * it was entered, in ISO 8601. The audit log's entry is the policy's, once per entry.
 */
export class RunningCostsSetEvent extends DomainEvent<{
  month: string;
  amount: number;
  adminId: string;
  at: string;
}> {}
