import { Exception } from '@Architecture/Domain';

const SERVICE = 'Payments';

/** Only an administrator reconciles: anyone else, signed in or not, is refused. */
export class NotAnAdministrator extends Exception {
  constructor() {
    super({
      service: SERVICE,
      type: 'NotAnAdministrator',
      message: 'Only an administrator of OpenStay reconciles the provider with its own record',
    });
  }
}

/** A day to reconcile is written YYYY-MM-DD, and is a day that exists. */
export class ReconciliationDateInvalid extends Exception {
  constructor({ date }: { date: string }) {
    super({
      service: SERVICE,
      type: 'ReconciliationDateInvalid',
      message: 'A day to reconcile is written YYYY-MM-DD',
      context: { date },
    });
  }
}
