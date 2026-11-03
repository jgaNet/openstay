import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidStatementDay,
  NoDayInStatement,
  TooManyStatementDays,
} from '@Contexts/Payments/Domain/Ledger/LedgerExceptions';

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A range of days as it arrived: the first day, and the day after the last one (the end is not a day). */
export interface StatementRangeFields {
  from: string;
  to: string;
}

/**
 * The days a statement covers: from `from` up to the day before `to`, at least one day, at most 365, each a real day written
 * YYYY-MM-DD. The same rules as a calendar's range (feature 35, request 4); Payments keeps its own copy, as it may not import Booking.
 */
export class StatementRange extends ValueObject<StatementRangeFields> {
  static readonly MAX_DAYS = 365;

  static create(raw: StatementRangeFields): IResult<StatementRange> {
    const from = dayOf(raw.from);
    const to = dayOf(raw.to);
    if (from === undefined || to === undefined) return Result.fail(new InvalidStatementDay());

    const days = (to - from) / DAY_MS;
    if (days < 1) return Result.fail(new NoDayInStatement());
    if (days > StatementRange.MAX_DAYS) return Result.fail(new TooManyStatementDays());

    return Result.ok(new StatementRange({ from: raw.from, to: raw.to }));
  }

  private constructor(fields: StatementRangeFields) {
    super(fields);
  }

  get details(): StatementRangeFields {
    return this.value;
  }

  protected equalsValue(a: StatementRangeFields, b: StatementRangeFields): boolean {
    return a.from === b.from && a.to === b.to;
  }
}

/** The day a YYYY-MM-DD text names, in milliseconds, or undefined when it names no real day. */
function dayOf(text: string): number | undefined {
  if (!DATE.test(text)) return undefined;
  const day = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== text) return undefined;
  return day;
}
