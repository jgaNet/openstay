import { Exception } from '@Architecture/Domain';

/** A decision the audit log is asked to write names no action, no subject, no administrator, or a time that is not one. */
export class InvalidAuditEntry extends Exception {
  constructor(field: string) {
    super({
      service: 'Backoffice',
      type: 'InvalidAuditEntry',
      message: 'An audit entry names its administrator, action, subject and time',
      context: { field },
    });
  }
}

/** Only an administrator reads the audit log. */
export class NotAnAdministrator extends Exception {
  constructor() {
    super({
      service: 'Backoffice',
      type: 'NotAnAdministrator',
      message: 'Only an administrator reads the audit log',
    });
  }
}
