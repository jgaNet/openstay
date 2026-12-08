import { Exception } from '@Architecture/Domain';

/** Only an administrator writes as the team to other accounts, and reads every team conversation (ADR 132). */
export class NotAnAdministrator extends Exception {
  constructor() {
    super({
      service: 'Messaging',
      type: 'NotAnAdministrator',
      message: 'Only an administrator writes as the OpenStay team and reads its conversations',
    });
  }
}
