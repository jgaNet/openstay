/**
 * Who OpenStay's administrators are: the accounts whose email is in ADMIN_EMAILS, a comma-separated list. Emails are compared
 * without case and without the spaces around them, as Email is written (docs/adr/0039-reconciliation-and-its-administrators.md).
 */
export class Administrators {
  private constructor(private readonly emails: ReadonlySet<string>) {}

  /** The administrators the list names; an absent or empty list names none. */
  static fromList(raw: string | undefined): Administrators {
    const emails = (raw ?? '')
      .split(',')
      .map(email => email.trim().toLowerCase())
      .filter(email => email.length > 0);
    return new Administrators(new Set(emails));
  }

  includes(email: string): boolean {
    return this.emails.has(email.trim().toLowerCase());
  }
}
