import { IResult, Result } from '@Architecture/Domain';

import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { InvalidReconciliationDate } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationExceptions';

const DAY_MS = 86_400_000;

/**
 * One day to reconcile, written YYYY-MM-DD: the instants from its midnight (UTC, as the ledger keeps them) up to the next one (ADR 41).
 */
export class ReconciledDay {
  private constructor(
    readonly date: string,
    readonly range: StatementRange,
  ) {}

  static create(raw: unknown): IResult<ReconciledDay> {
    if (typeof raw !== 'string') return Result.fail(new InvalidReconciliationDate(raw));

    const start = Date.parse(`${raw}T00:00:00.000Z`);
    if (Number.isNaN(start)) return Result.fail(new InvalidReconciliationDate(raw));

    // The range refuses what is not a day of the calendar, a day that a lenient parser rolled over included.
    const range = StatementRange.create({ from: raw, to: new Date(start + DAY_MS).toISOString().slice(0, 10) });
    if (range.isFailure()) return Result.fail(new InvalidReconciliationDate(raw));

    return Result.ok(new ReconciledDay(raw, range.data));
  }
}
