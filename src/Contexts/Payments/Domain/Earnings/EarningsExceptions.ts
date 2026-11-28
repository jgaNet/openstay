import { Exception } from '@Architecture/Domain';

/** A year is written YYYY, four digits, from 1000 to 9998 (ADR 50). */
export class InvalidEarningsYear extends Exception {
  constructor(year: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidEarningsYear',
      message: 'A year is written YYYY, four digits, as in 2026',
      context: { year: String(year) },
    });
  }
}
