import type { Account } from '../accounts/accounts';
import { EMAIL_SHAPE, normalizeEmail } from '../accounts/accounts';
import { HttpError } from '../http';

/**
 * The administrators, from `ADMIN_EMAILS`: a comma-separated list of the emails of the accounts that are OpenStay's
 * administrators. Unset or blank means there are none. An entry that is not an email address stops the application from
 * starting, so a typo is not an administrator that silently is not one.
 */
export function administratorsFromEnvironment(value: string | undefined): ReadonlySet<string> {
  if (value === undefined || value.trim() === '') {
    return new Set();
  }
  const emails = value
    .split(',')
    .map(entry => normalizeEmail(entry))
    .filter(entry => entry !== '');
  const invalid = emails.filter(email => !EMAIL_SHAPE.test(email));
  if (invalid.length > 0) {
    throw new Error(`ADMIN_EMAILS must be a comma-separated list of email addresses: ${invalid.join(', ')}`);
  }
  return new Set(emails);
}

/** Only an administrator may reconcile: any other signed-in account is `403`. */
export function requireAdministrator(actor: Account, administrators: ReadonlySet<string>): void {
  if (!administrators.has(actor.email)) {
    throw new HttpError(403, 'only an administrator can reconcile payments');
  }
}
