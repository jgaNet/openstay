import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** A statement's day is written YYYY-MM-DD, and is a day that exists. */
export class StatementDateInvalid extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'StatementDateInvalid',
      message: 'A day of the statement is written YYYY-MM-DD',
      context: { date },
    });
  }
}

/** A statement's range runs from a day up to the day before another: `to` is after `from`, so it holds at least one day. */
export class StatementRangeHasNoDay extends Exception {
  constructor({ from, to }: { from: string; to: string }) {
    super({
      service: SERVICE,
      type: 'StatementRangeHasNoDay',
      message: 'The statement must cover at least one day: from a day up to the day before another',
      context: { from, to },
    });
  }
}
