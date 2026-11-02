import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { StatementDateInvalid, StatementRangeHasNoDay } from '@Contexts/Payments/Domain/Statement/StatementExceptions';

/** A range as the request sent it: two days, each written YYYY-MM-DD. */
export interface StatementRangeFields {
  from: string;
  to: string;
}

export interface StatementRangeValue {
  from: string;
  to: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The day as written, when it is a day of the calendar (UTC); undefined otherwise. */
function dayOf(raw: string): string | undefined {
  if (!DAY.test(raw)) return undefined;
  const time = Date.parse(`${raw}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== raw ? undefined : raw;
}

/**
 * The days a statement covers, valid by construction: from a day up to the day before another, both in UTC, so that `to` is
 * after `from` (docs/adr/0037-the-host-statement.md). Whether the lines fall in it is the statement's, not the range's.
 */
export class StatementRange extends ValueObject<StatementRangeValue> {
  private constructor(value: StatementRangeValue) {
    super(value);
  }

  static from(raw: StatementRangeFields): IResult<StatementRange> {
    const from = dayOf(raw.from);
    if (!from) return Result.fail(new StatementDateInvalid({ date: raw.from }));
    const to = dayOf(raw.to);
    if (!to) return Result.fail(new StatementDateInvalid({ date: raw.to }));
    if (to <= from) return Result.fail(new StatementRangeHasNoDay({ from, to }));

    return Result.ok(new StatementRange({ from, to }));
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  protected equalsValue(a: StatementRangeValue, b: StatementRangeValue): boolean {
    return a.from === b.from && a.to === b.to;
  }
}
