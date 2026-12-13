import { DomainEvent, Exception } from '@Architecture/Domain';

/**
 * An account was given its welcome stamp (ADR 145): the first stamp of its passport, dated the day it was stamped, as a real stamp
 * is. An account is stamped when its email is first verified; an account made before the stamp, whose email is verified, is stamped
 * once, at the first start after, on that day. `id` is the stamping's, made here, under which the welcome email is sent once;
 * `on` is the day, `YYYY-MM-DD`.
 */
export class AccountWelcomedEvent extends DomainEvent<{ id: string; accountId: string; on: string }> {}

/** The welcome stamp comes with a verified email: an account whose email is not verified waits for it. */
export class EmailNotVerifiedYet extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'EmailNotVerifiedYet',
      message: 'The email of the account is not verified yet',
    });
  }
}

/** A day as Port Ouvert writes one: `YYYY-MM-DD`, a real date. */
export function isDay(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}
