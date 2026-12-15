/**
 * The administrators of Akoste: the accounts whose email is in `ADMIN_EMAILS`, a comma-separated list (ADR 41). Accounts decides
 * who they are; a context that needs to know asks Accounts' read model, never this list.
 */
export class Administrators {
  private readonly emails: ReadonlySet<string>;

  constructor(list: string) {
    this.emails = new Set(
      list
        .split(',')
        .map(email => email.trim().toLowerCase())
        .filter(email => email !== ''),
    );
  }

  includes(email: string): boolean {
    return this.emails.has(email.trim().toLowerCase());
  }

  /** Every administrator's email, lower-cased: what the read model finds their accounts by. */
  all(): string[] {
    return [...this.emails];
  }
}
