import { Account, EMAIL_PATTERN, emailKey } from './accounts';

/**
 * Checks `ADMIN_EMAILS`: a comma-separated list of email addresses, each of which must be one. Returns the addresses trimmed,
 * in the order given. An empty list names no administrator.
 */
export function checkAdminEmails(list: string): string[] {
  const emails = list
    .split(',')
    .map(email => email.trim())
    .filter(email => email !== '');
  if (emails.some(email => !EMAIL_PATTERN.test(email))) {
    throw new Error('ADMIN_EMAILS is a comma-separated list of email addresses');
  }
  return emails;
}

/**
 * OpenStay's administrators: the accounts whose email is in the list they were made from. An account is one by its email alone,
 * whatever its roles, and the email is compared as accounts are looked up (whatever its case, and its spaces at the ends).
 */
export class Administrators {
  private readonly keys: Set<string>;

  constructor(emails: string[]) {
    this.keys = new Set(emails.map(emailKey));
  }

  includes(account: Account): boolean {
    return this.keys.has(emailKey(account.email));
  }
}
