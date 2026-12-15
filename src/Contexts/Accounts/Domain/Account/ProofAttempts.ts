import { Exception } from '@Architecture/Domain';

/**
 * What an account counts against guessing (ADR 155), beside the five wrong codes a code of its email takes (request 76): the codes
 * sent to its email, and the wrong codes given, over a day; and the wrong proofs given when it proves itself again (a password, a
 * two-factor code) to turn two-factor sign-in on or off or to change its email, over a quarter of an hour. Counted by account, not by
 * code: asking for a new code starts no new count.
 */

/** A new code to verify the email is sent a minute after the last one at the soonest. */
export const EMAIL_CODE_INTERVAL_SECONDS = 60;

/** At most ten codes to verify the email are sent to an account a day (a day of UTC). */
export const EMAIL_CODES_A_DAY = 10;

/** Twenty wrong codes in a day, whatever the code they were given for, lock the verification of the email until the next day. */
export const WRONG_EMAIL_CODES_A_DAY = 20;

/** Five wrong proofs within a quarter of an hour lock proving it again until the first of them is a quarter of an hour old. */
export const WRONG_PROOFS_LIMIT = 5;
export const WRONG_PROOFS_WINDOW_SECONDS = 15 * 60;

/** The codes sent to the account's email on `day` (`YYYY-MM-DD`, UTC), the last one at `lastAt`, and the wrong codes given that day. */
export interface EmailCodeTally {
  day: string;
  sent: number;
  lastAt: string;
  wrong: number;
}

/** The day of an instant, `YYYY-MM-DD`, in UTC: the day the email's counts are kept for. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The tally as it stands on the day of `at`: a tally of another day counts nothing that day, but keeps when the last code was sent. */
export function tallyOn(tally: EmailCodeTally | null, at: Date): EmailCodeTally | null {
  if (tally === null) return null;
  return tally.day === dayOf(at) ? tally : { day: dayOf(at), sent: 0, lastAt: tally.lastAt, wrong: 0 };
}

/** The wrong proofs still counted at `at`: those given within the last quarter of an hour. */
export function recentProofs(wrongProofs: string[], at: Date): string[] {
  const since = at.getTime() - WRONG_PROOFS_WINDOW_SECONDS * 1000;
  return wrongProofs.filter(each => Date.parse(each) > since);
}

/** A stored tally: a day, whole counts not below zero, and an instant. */
export function isStoredTally(tally: EmailCodeTally): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(tally.day) &&
    Number.isInteger(tally.sent) &&
    tally.sent >= 0 &&
    Number.isInteger(tally.wrong) &&
    tally.wrong >= 0 &&
    !Number.isNaN(Date.parse(tally.lastAt))
  );
}

/** Stored wrong proofs: instants, as many as the limit at most. */
export function isStoredProofs(wrongProofs: string[]): boolean {
  return (
    Array.isArray(wrongProofs) &&
    wrongProofs.length <= WRONG_PROOFS_LIMIT &&
    wrongProofs.every(each => typeof each === 'string' && !Number.isNaN(Date.parse(each)))
  );
}

export class EmailCodeAskedTooSoon extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'EmailCodeAskedTooSoon',
      message: 'A new code is sent a minute after the last one: wait a moment',
    });
  }
}

export class TooManyEmailCodes extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TooManyEmailCodes',
      message: 'Ten codes were sent today: ask again tomorrow',
    });
  }
}

/** Twenty wrong codes today: even the right code is refused until the next day (UTC). */
export class EmailVerificationLocked extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'EmailVerificationLocked',
      message: 'Too many wrong codes today: verify the email tomorrow',
    });
  }
}

/** The password given to prove it again is not the account's. */
export class WrongPassword extends Exception {
  constructor() {
    super({ service: 'Accounts', type: 'WrongPassword', message: 'The password is wrong' });
  }
}

/** Five wrong passwords or codes within a quarter of an hour: proving it again is refused, even right, until the time passes. */
export class TooManyWrongProofs extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TooManyWrongProofs',
      message: 'Too many wrong passwords or codes: try again in a quarter of an hour',
    });
  }
}
