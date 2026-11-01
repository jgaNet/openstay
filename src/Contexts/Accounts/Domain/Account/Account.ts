import { AggregateRoot, Id } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { AccountSnapshot } from '@Contexts/Accounts/Domain/Account/DTOs';
import { AccountRegisteredEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';

/**
 * An account: one person, known by an email, with the hash of its password and one or two roles.
 * The password is hashed by the application before it gets here (the hash is a plain value, which
 * this aggregate keeps); the email and the roles are already valid, being value objects.
 */
export class Account extends AggregateRoot {
  readonly #email: Email;
  readonly #passwordHash: string;
  readonly #roles: AccountRoles;

  private constructor({
    id,
    version,
    email,
    passwordHash,
    roles,
  }: {
    id: Id;
    version: number;
    email: Email;
    passwordHash: string;
    roles: AccountRoles;
  }) {
    super(id, version);
    this.#email = email;
    this.#passwordHash = passwordHash;
    this.#roles = roles;
  }

  /** A new account: its Id is generated here, and its registration is recorded. */
  static create({ email, passwordHash, roles }: { email: Email; passwordHash: string; roles: AccountRoles }): Account {
    const account = new Account({ id: Id.generate(), version: 0, email, passwordHash, roles });
    account.record(AccountRegisteredEvent.set({ accountId: account.id.value, email: email.value, roles: roles.value }));
    return account;
  }

  /** Rebuilds an account from storage. Records nothing; corrupted data is a programming error, so it throws. */
  static fromSnapshot(snapshot: AccountSnapshot): Account {
    const email = Email.create(snapshot.email);
    const roles = AccountRoles.create(snapshot.roles);
    if (email.isFailure() || roles.isFailure()) {
      throw new Error(`The stored account ${snapshot.id} is corrupted`);
    }
    return new Account({
      id: new Id(snapshot.id),
      version: snapshot.version,
      email: email.data,
      passwordHash: snapshot.passwordHash,
      roles: roles.data,
    });
  }

  toSnapshot(): AccountSnapshot {
    return {
      id: this.id.value,
      email: this.#email.value,
      passwordHash: this.#passwordHash,
      roles: this.#roles.value,
      version: this.version,
    };
  }

  get id(): Id {
    return this._id;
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
}
