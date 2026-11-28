import { Exception } from '@Architecture/Domain';

/** The refusals of the BankDetails aggregate: one class per rule, so that a client can act on each differently. */

/** An IBAN is two letters, two digits and 11 to 30 letters or digits, with right check digits (ADR 72). */
export class InvalidIban extends Exception {
  constructor(iban: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidIban',
      message: 'The IBAN is not valid',
      context: { iban: String(iban) },
    });
  }
}

/** The holder of an account is 1 to 100 characters, not only spaces (ADR 72). */
export class InvalidHolder extends Exception {
  constructor(holder: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidHolder',
      message: 'The holder of the account is 1 to 100 characters, not only spaces',
      context: { holder: String(holder) },
    });
  }
}
