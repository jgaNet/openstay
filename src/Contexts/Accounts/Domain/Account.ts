import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountRoles } from '@Contexts/Accounts/Domain/AccountRoles';
import { AccountRegisteredEvent } from '@Contexts/Accounts/Domain/Events/AccountRegisteredEvent';
import { AccountClosedEvent } from '@Contexts/Accounts/Domain/Events/AccountClosedEvent';

/** What the database holds of an account, as it was last written. */
export interface AccountSnapshot {
  id: string;
  email: string;
  passwordHash: string;
  roles: string[];
  version: number;
}

/**
 * One person, known by an email, with a password hash and one or two roles. The account generates its
 * own identity, and records its creation: the rule that an email is used once is the repository's fact,
 * asked by the handler before it creates the account.
 */
export class Account extends AggregateRoot {
  readonly email: Email;
  readonly passwordHash: string;
  readonly roles: AccountRoles;

  private constructor(id: Id, email: Email, passwordHash: string, roles: AccountRoles, version: number) {
    super(id, version);
    this.email = email;
    this.passwordHash = passwordHash;
    this.roles = roles;
  }

  static create({
    email,
    passwordHash,
    roles,
  }: {
    email: Email;
    passwordHash: string;
    roles: AccountRoles;
  }): IResult<Account> {
    const account = new Account(Id.generate(), email, passwordHash, roles, 0);
    account.record(
      AccountRegisteredEvent.set({ accountId: account._id.value, email: email.value, roles: roles.values }),
    );
    return Result.ok(account);
  }

  /**
   * The account closes itself: records AccountClosed. The account's email and password go with it, when the repository removes the
   * account at the version it was read at (ADR 54); a stay to come is refused before this, by the handler, and never here.
   */
  close(): void {
    this.record(AccountClosedEvent.set({ accountId: this._id.value }));
  }

  /** Rebuilds an account from storage: records nothing, and corrupted storage is a programming error, not a refusal. */
  static fromSnapshot({ id, email, passwordHash, roles, version }: AccountSnapshot): Account {
    const parsedEmail = Email.create(email);
    if (parsedEmail.isFailure()) throw new Error(`Corrupted email of account ${id}`);

    const parsedRoles = AccountRoles.create(roles);
    if (parsedRoles.isFailure()) throw new Error(`Corrupted roles of account ${id}`);

    return new Account(new Id(id), parsedEmail.data, passwordHash, parsedRoles.data, version);
  }
}
