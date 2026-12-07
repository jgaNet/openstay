import { Exception } from '@Architecture/Domain';

/**
 * An administrator acts as an account only with two-factor authentication on their own account (ADR 124): the guard is
 * required, not offered.
 */
export class ActingNeedsTwoFactor extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'ActingNeedsTwoFactor',
      message: 'Turn on two-factor authentication on your own account before acting as another',
    });
  }
}

/** The reason an administrator gives for acting as an account is 10 to 500 characters once trimmed (ADR 124). */
export class InvalidActingReason extends Exception {
  constructor(reason: unknown) {
    super({
      service: 'Accounts',
      type: 'InvalidActingReason',
      message: 'The reason is 10 to 500 characters',
      context: { length: typeof reason === 'string' ? [...reason.trim()].length : null },
    });
  }
}

/** One acting session per administrator at a time: the open one is ended before another is started (ADR 124). */
export class AlreadyActing extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'AlreadyActing',
      message: 'You are already acting as an account: end that session first',
    });
  }
}

/** An administrator never acts as another administrator: the guard is the person, and taking their account is taking it (ADR 124). */
export class CannotActAsAnAdministrator extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'CannotActAsAnAdministrator',
      message: 'An administrator does not act as another administrator',
    });
  }
}

/** Only the administrator who started an acting session ends it. */
export class NotYourActingSession extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'NotYourActingSession',
      message: 'Only the administrator who started this session ends it',
    });
  }
}

/**
 * The acting session is over: ended by its administrator, or past its hour (ADR 124). A token of the session proves nothing
 * from then on, and the session cannot be ended again.
 */
export class ActingSessionEnded extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'ActingSessionEnded',
      message: 'The session acting as this account has ended',
    });
  }
}
