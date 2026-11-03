import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidReconciliationDay } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day a reconciliation compares, written YYYY-MM-DD: a real day, as the provider and the ledger name days, in UTC (ADR 41). */
export class ReconciliationDay extends ValueObject<string> {
  static create(raw: string): IResult<ReconciliationDay> {
    if (!DATE.test(raw)) return Result.fail(new InvalidReconciliationDay());
    const day = Date.parse(`${raw}T00:00:00Z`);
    if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== raw) {
      return Result.fail(new InvalidReconciliationDay());
    }
    return Result.ok(new ReconciliationDay(raw));
  }

  private constructor(day: string) {
    super(day);
  }

  get details(): string {
    return this.value;
  }

  protected equalsValue(a: string, b: string): boolean {
    return a === b;
  }
}
