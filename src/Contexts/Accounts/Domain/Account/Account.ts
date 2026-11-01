import { AggregateRoot, Id } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountRegisteredEvent } from './AccountRegistered';
import { AccountRoles } from './AccountRoles';

export interface AccountSnapshot {
  id: string;
  email: string;
  passwordHash: string;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  roles: string[];
  version: number;
}

/**
 * An account: one person, known by an email, with the hash of a password and one or two roles.
 * Its values are validated by the value objects it is built from (Email, Password, AccountRoles),
 * so `register()` cannot fail; the rebuilding from storage re-runs the same validation and throws
 * on corrupted data, since that is a programming error and not a refusal.
 */
export class Account extends AggregateRoot {
  readonly #email: Email;
  readonly #passwordHash: string;
  readonly #roles: AccountRoles;

  private constructor(id: Id, email: Email, passwordHash: string, roles: AccountRoles, version: number) {
    super(id, version);
    this.#email = email;
    this.#passwordHash = passwordHash;
    this.#roles = roles;
  }

  static register({
    email,
    passwordHash,
    roles,
  }: {
    email: Email;
    passwordHash: string;
    roles: AccountRoles;
  }): Account {
    const account = new Account(Id.generate(), email, passwordHash, roles, 0);
    account.record(
      AccountRegisteredEvent.set({ accountId: account._id.value, email: email.value, roles: roles.value }),
    );
    return account;
  }

  static fromSnapshot(snapshot: AccountSnapshot): Account {
    const email = Email.create(snapshot.email);
    if (email.isFailure()) throw new Error(`Account ${snapshot.id} holds an invalid email`);
    const roles = AccountRoles.create(snapshot.roles);
    if (roles.isFailure()) throw new Error(`Account ${snapshot.id} holds invalid roles`);

    return new Account(new Id(snapshot.id), email.data, snapshot.passwordHash, roles.data, snapshot.version);
  }

  get email(): Email {
    return this.#email;
  }

  get passwordHash(): string {
    return this.#passwordHash;
  }

  get roles(): AccountRoles {
    return this.#roles;
  }

  toSnapshot(): AccountSnapshot {
    return {
      id: this._id.value,
      email: this.#email.value,
      passwordHash: this.#passwordHash,
      roles: this.#roles.value,
      version: this.version,
    };
  }
}
