import { Exception } from '@Architecture/Domain';

export class InvalidTaxMonth extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidTaxMonth',
      message: 'A tourist tax month is a real month, written YYYY-MM',
    });
  }
}

export class InvalidStatementDay extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidStatementDay',
      message: 'A statement starts and ends on a real day, written YYYY-MM-DD',
    });
  }
}

export class NoDayInStatement extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'NoDayInStatement',
      message: 'A statement covers at least one day: from must be before to',
    });
  }
}

export class TooManyStatementDays extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'TooManyStatementDays',
      message: 'A statement covers at most 365 days',
    });
  }
}

export class InvalidEarningsYear extends Exception {
  constructor() {
    super({
      service: 'Payments',
      type: 'InvalidEarningsYear',
      message: 'Earnings are read for a real year, written YYYY',
    });
  }
}
