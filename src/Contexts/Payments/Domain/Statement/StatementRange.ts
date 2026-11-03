import { IResult, Result } from '@Architecture/Domain';

import { InvalidStatementRange } from './StatementExceptions';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The days a statement covers: from `from` up to the day before `to` (`to` is not part of it, as in the nights of a stay, ADR 39).
 * Both are real calendar days, written YYYY-MM-DD, and `to` is later than `from`. The instants are UTC midnights, the provider's
 * moments being UTC too.
 */
export class StatementRange {
  readonly from: string;
  readonly to: string;

  private constructor(from: string, to: string) {
    this.from = from;
    this.to = to;
  }

  static create(raw: { from: unknown; to: unknown }): IResult<StatementRange> {
    const { from, to } = raw;
    if (typeof from !== 'string' || typeof to !== 'string') return Result.fail(new InvalidStatementRange(from, to));
    if (!isDay(from) || !isDay(to) || from >= to) return Result.fail(new InvalidStatementRange(from, to));
    return Result.ok(new StatementRange(from, to));
  }

  /** The first instant of the range, inclusive. */
  get fromInstant(): string {
    return `${this.from}T00:00:00.000Z`;
  }

  /** The end of the range, exclusive: the first instant that is not part of it. */
  get toInstant(): string {
    return `${this.to}T00:00:00.000Z`;
  }
}

/** A YYYY-MM-DD string that is a day of the calendar, not a string that only looks like one (2026-02-30 is refused). */
function isDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}
