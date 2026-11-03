import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { AccountSnapshot } from '@Contexts/Accounts/Domain/Account/DTOs';
import { AccountAlreadyClosed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { AccountClosedEvent, AccountRegisteredEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';

/**
 * An account: one person, known by an email, with the hash of its password and one or two roles.
 * The password is hashed by the application before it gets here (the hash is a plain value, which
 * this aggregate keeps); the email and the roles are already valid, being value objects.
 *
 * An account closes once, by its own choice: its email and password go, so it can no longer sign in and its email is free
 * again, and the account keeps its id and roles (docs/adr/0051-closing-an-account.md).
 */
export class Account extends AggregateRoot {
  #email: Email | undefined;
  #passwordHash: string | undefined;
  readonly #roles: AccountRoles;
  #closedAt: Date | undefined;

  private constructor({
    id,
    version,
    email,
    passwordHash,
    roles,
    closedAt,
  }: {
    id: Id;
    version: number;
    email: Email | undefined;
    passwordHash: string | undefined;
    roles: AccountRoles;
    closedAt: Date | undefined;
  }) {
    super(id, version);
    this.#email = email;
    this.#passwordHash = passwordHash;
    this.#roles = roles;
    this.#closedAt = closedAt;
  }

  /** A new account: its Id is generated here, and its registration is recorded. */
  static create({ email, passwordHash, roles }: { email: Email; passwordHash: string; roles: AccountRoles }): Account {
    const account = new Account({
      id: Id.generate(),
      version: 0,
      email,
      passwordHash,
      roles,
      closedAt: undefined,
    });
    account.record(AccountRegisteredEvent.set({ accountId: account.id.value, email: email.value, roles: roles.value }));
    return account;
  }

  /**
   * Rebuilds an account from storage. Records nothing; corrupted data is a programming error, so it throws. A closed account
   * has no email and no password, and a stored one that has either is corrupted.
   */
  static fromSnapshot(snapshot: AccountSnapshot): Account {
    const roles = AccountRoles.create(snapshot.roles);
    if (roles.isFailure()) throw new Error(`The stored account ${snapshot.id} is corrupted`);

    if (snapshot.closedAt !== null) {
      if (snapshot.email !== null || snapshot.passwordHash !== null) {
        throw new Error(`The stored account ${snapshot.id} is corrupted`);
      }
      return new Account({
        id: new Id(snapshot.id),
        version: snapshot.version,
        email: undefined,
        passwordHash: undefined,
        roles: roles.data,
        closedAt: new Date(snapshot.closedAt),
      });
    }

    const email = snapshot.email === null ? undefined : Email.create(snapshot.email);
    if (email === undefined || email.isFailure() || snapshot.passwordHash === null) {
      throw new Error(`The stored account ${snapshot.id} is corrupted`);
    }
    return new Account({
      id: new Id(snapshot.id),
      version: snapshot.version,
      email: email.data,
      passwordHash: snapshot.passwordHash,
      roles: roles.data,
      closedAt: undefined,
    });
  }

  toSnapshot(): AccountSnapshot {
    return {
      id: this.id.value,
      email: this.#email?.value ?? null,
      passwordHash: this.#passwordHash ?? null,
      roles: this.#roles.value,
      closedAt: this.#closedAt?.toISOString() ?? null,
      version: this.version,
    };
  }

  /**
   * The account closes: its email and password are forgotten, and the closing is recorded. An account closes once; closing
   * one already closed is refused, named. Whether a stay is to come is decided before this, by the command.
   */
  close(at: Date = new Date()): IResult {
    if (this.#closedAt !== undefined) return Result.fail(new AccountAlreadyClosed({ accountId: this.id.value }));

    this.#email = undefined;
    this.#passwordHash = undefined;
    this.#closedAt = at;
    this.record(AccountClosedEvent.set({ accountId: this.id.value }));
    return Result.ok();
  }

  get id(): Id {
    return this._id;
  }

  /** The account's email, or undefined once it is closed. */
  get email(): Email | undefined {
    return this.#email;
  }

  /** The hash of the account's password, or undefined once it is closed. */
  get passwordHash(): string | undefined {
    return this.#passwordHash;
  }

  get roles(): AccountRoles {
    return this.#roles;
  }

  /** Whether the account closed. */
  get closed(): boolean {
    return this.#closedAt !== undefined;
  }
}
