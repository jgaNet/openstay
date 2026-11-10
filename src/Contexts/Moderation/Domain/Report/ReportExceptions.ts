import { Exception } from '@Architecture/Domain';

/** A reason is 1 to 500 characters. */
export class InvalidReportReason extends Exception {
  constructor(length: number) {
    super({
      service: 'Moderation',
      type: 'InvalidReportReason',
      message: 'A reason is 1 to 500 characters',
      context: { length },
    });
  }
}

/** Only an administrator reads a report. */
export class NotAnAdministrator extends Exception {
  constructor() {
    super({ service: 'Moderation', type: 'NotAnAdministrator', message: 'Only an administrator reads a report' });
  }
}

/** No report has this id. */
export class ReportNotFound extends Exception {
  constructor(id: string) {
    super({ service: 'Moderation', type: 'ReportNotFound', message: 'No report has this id', context: { id } });
  }
}
