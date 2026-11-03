import { Exception } from '@Architecture/Domain';

export class InvalidReconciliationDay extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidReconciliationDay',
      message: 'A reconciliation is for a real day, written YYYY-MM-DD',
    });
  }
}
