import { Exception } from '@Architecture/Domain';

/** Only an administrator reconciles the provider's transactions with Port Ouvert's ledger (ADR 41). */
export class NotAnAdministrator extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NotAnAdministrator',
      message: "Only an administrator reconciles the provider's transactions",
    });
  }
}

/** A day to reconcile is a real calendar day, written YYYY-MM-DD (ADR 41). */
export class InvalidReconciliationDate extends Exception {
  constructor(date: unknown) {
    super({
      service: 'Payments',
      type: 'InvalidReconciliationDate',
      message: 'A day to reconcile is a day of the calendar, written YYYY-MM-DD',
      context: { date: String(date) },
    });
  }
}
