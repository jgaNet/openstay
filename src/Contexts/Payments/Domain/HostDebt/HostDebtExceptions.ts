import { Exception } from '@Architecture/Domain';

/** What a host owes, and what is deducted of it, is a whole number of cents, never below zero (ADR 161). */
export class InvalidHostDebtAmount extends Exception {
  constructor(amount: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidHostDebtAmount',
      message: 'What a host owes is a whole number of cents, never below zero',
      context: { amount: String(amount) },
    });
  }
}
