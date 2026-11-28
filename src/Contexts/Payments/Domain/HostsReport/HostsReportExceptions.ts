import { Exception } from '@Architecture/Domain/Exception';

/** A year that is not four digits, the year the yearly report on hosts is asked for (feature 94). */
export class InvalidHostsReportYear extends Exception {
  constructor(year: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidHostsReportYear',
      message: `A year is written with four digits, YYYY, not ${String(year)}`,
    });
  }
}
