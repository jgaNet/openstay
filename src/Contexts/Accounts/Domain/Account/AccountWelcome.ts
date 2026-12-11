import { DomainEvent } from '@Architecture/Domain';

/**
 * An account was given its welcome stamp (ADR 145): the first stamp of its passport, dated the day it was stamped, as a real stamp
 * is. An account is stamped when it registers; an account made before the stamp existed is stamped once, at the first start after,
 * on that day. `on` is the day, `YYYY-MM-DD`.
 */
export class AccountWelcomedEvent extends DomainEvent<{ accountId: string; on: string }> {}

/** A day as OpenStay writes one: `YYYY-MM-DD`, a real date. */
export function isDay(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}
