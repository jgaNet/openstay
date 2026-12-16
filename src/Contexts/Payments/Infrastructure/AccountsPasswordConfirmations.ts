import { Email } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IPasswordConfirmations } from '@Contexts/Payments/Application/Ports/IPasswordConfirmations';

/** Checks a password against what Accounts stored for it; the hash is Accounts' own, and so is how it is checked. */
export type PasswordCheck = (password: string, hash: string | null) => Promise<boolean>;

/** The sign-in attempts of an email, which a wrong password here counts in (the same failures the sign-in counts in, ADR 159). */
export interface PasswordAttempts {
  allowed(email: string): Promise<boolean>;
  failed(email: string): Promise<void>;
  succeeded(email: string): Promise<void>;
}

/**
 * Answers Payments' question from Accounts' read model (ADR 156): the account's email and its stored password, checked as a sign-in
 * checks it. A suspended or closed account confirms nothing. A wrong password counts as a failed sign-in of the account's email, and an
 * email held back from signing in confirms nothing either, so that this is no way to guess a password the sign-in would stop.
 */
export class AccountsPasswordConfirmations implements IPasswordConfirmations {
  constructor(
    private readonly accounts: IAccountQueries,
    private readonly check: PasswordCheck,
    private readonly attempts?: PasswordAttempts,
  ) {}

  async confirms(accountId: string, password: unknown): Promise<boolean> {
    if (typeof password !== 'string' || password === '') return false;
    const view = await this.accounts.findView(accountId);
    const email = view ? Email.create(view.email) : null;
    const credentials = email?.isSuccess() ? await this.accounts.findCredentials(email.data) : null;
    if (!view || !credentials || credentials.id !== accountId || credentials.suspended) {
      await this.check(password, null);
      return false;
    }
    if (this.attempts && !(await this.attempts.allowed(view.email))) return false;

    const matches = await this.check(password, credentials.passwordHash);
    if (!matches) {
      await this.attempts?.failed(view.email);
      return false;
    }
    await this.attempts?.succeeded(view.email);
    return true;
  }
}
