import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountSnapshot } from '@Contexts/Accounts/Domain/Account/DTOs';
import { AccountRole, AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { InvalidPasswordHash } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { AccountRegisteredEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';

/**
 * One person, known by an email, with a password (kept hashed) and one or two roles. Whether the
 * email is free is a fact about the other accounts: the domain service AccountRegistration asks it
 * before it calls `register()`.
 */
export class Account extends AggregateRoot {
  private constructor(
    id: Id,
    readonly email: Email,
    readonly passwordHash: string,
    readonly roles: AccountRoles,
    readonly registeredAt: Date,
    version: number,
  ) {
    super(id, version);
  }

  static register({
    email,
    passwordHash,
    roles,
    now = new Date(),
  }: {
    email: string;
    passwordHash: string;
    roles: readonly unknown[];
    now?: Date;
  }): IResult<Account> {
    const validEmail = Email.create(email);
    if (validEmail.isFailure()) return validEmail;
    const validRoles = AccountRoles.create(roles);
    if (validRoles.isFailure()) return validRoles;
    if (!passwordHash) return Result.fail(new InvalidPasswordHash());

    const account = new Account(Id.generate(), validEmail.data, passwordHash, validRoles.data, now, 0);
    account.record(
      AccountRegisteredEvent.set({
        accountId: account._id.value,
        email: account.email.value,
        roles: [...account.roles.value],
      }),
    );
    return Result.ok(account);
  }

  static fromSnapshot(snapshot: AccountSnapshot): Account {
    const email = Email.create(snapshot.email);
    const roles = AccountRoles.create(snapshot.roles);
    if (email.isFailure() || roles.isFailure() || !snapshot.passwordHash) {
      throw new Error(`Corrupted account snapshot ${snapshot.id}`);
    }
    return new Account(
      new Id(snapshot.id),
      email.data,
      snapshot.passwordHash,
      roles.data,
      new Date(snapshot.registeredAt),
      snapshot.version,
    );
  }

  toSnapshot(): AccountSnapshot {
    return {
      id: this._id.value,
      email: this.email.value,
      passwordHash: this.passwordHash,
      roles: [...this.roles.value] as AccountRole[],
      registeredAt: this.registeredAt.toISOString(),
      version: this.version,
    };
  }
}
