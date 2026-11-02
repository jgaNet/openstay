import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { ReconciliationDateInvalid } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day as written, when it is a day of the calendar (UTC); undefined otherwise. */
function dayOf(raw: string): string | undefined {
  if (!DAY.test(raw)) return undefined;
  const time = Date.parse(`${raw}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== raw ? undefined : raw;
}

/** The day a reconciliation compares, valid by construction: a day of the calendar, written YYYY-MM-DD (UTC, as the statement's). */
export class ReconciliationDay extends ValueObject<string> {
  private constructor(day: string) {
    super(day);
  }

  static create(raw: string): IResult<ReconciliationDay> {
    const day = dayOf(raw);
    if (!day) return Result.fail(new ReconciliationDateInvalid({ date: raw }));
    return Result.ok(new ReconciliationDay(day));
  }

  protected equalsValue(a: string, b: string): boolean {
    return a === b;
  }
}
