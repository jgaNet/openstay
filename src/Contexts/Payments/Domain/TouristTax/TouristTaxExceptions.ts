import { Exception } from '@Architecture/Domain';

/** A month the tourist tax is read of is a calendar month written YYYY-MM, with a month from 01 to 12 (ADR 42). */
export class InvalidTouristTaxMonth extends Exception {
  constructor(month: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidTouristTaxMonth',
      message: 'A month is written YYYY-MM',
      context: { month: String(month) },
    });
  }
}
