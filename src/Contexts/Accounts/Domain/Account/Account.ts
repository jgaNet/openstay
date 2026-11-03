import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountClosedEvent } from './AccountClosed';
import { AccountIsClosed, StayToCome } from './AccountClosureExceptions';
import { AccountRegisteredEvent } from './AccountRegistered';
import { AccountRoles } from './AccountRoles';

export interface AccountSnapshot {
  id: string;
  /** Null once the account is closed: its email is then free for a new account (ADR 52). */
  email: string | null;
  /** Null once the account is closed. */
  passwordHash: string | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  roles: string[];
  version: number;
}

/**
 * An account: one person, known by an email, with the hash of a password and one or two roles.
 * Its values are validated by the value objects it is built from (Email, Password, AccountRoles),
 * so `register()` cannot fail; the rebuilding from storage re-runs the same validation and throws
 * on corrupted data, since that is a programming error and not a refusal.
 *
 * An account closes itself (ADR 52): its email and password go, and it can no longer sign in. Its id stays, since the
 * bookings, payments and receipts that name it are kept. Closing is refused while a stay is to come, a fact the caller reads
 * from Booking and passes in.
 */
export class Account extends AggregateRoot {
  #email: Email | null;
  #passwordHash: string | null;
  readonly #roles: AccountRoles;

  private constructor(id: Id, email: Email | null, passwordHash: string | null, roles: AccountRoles, version: number) {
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
    const roles = AccountRoles.create(snapshot.roles);
    if (roles.isFailure()) throw new Error(`Account ${snapshot.id} holds invalid roles`);

    if ((snapshot.email === null) !== (snapshot.passwordHash === null)) {
      throw new Error(`Account ${snapshot.id} is half closed: its email and its password must both go`);
    }
    let email: Email | null = null;
    if (snapshot.email !== null) {
      const parsed = Email.create(snapshot.email);
      if (parsed.isFailure()) throw new Error(`Account ${snapshot.id} holds an invalid email`);
      email = parsed.data;
    }

    return new Account(new Id(snapshot.id), email, snapshot.passwordHash, roles.data, snapshot.version);
  }

  /**
   * The account closes itself: its email and password go, and it records AccountClosed. Refused when it is closed already,
   * and while a stay is to come, as traveller or as host: `staysToCome` is what Booking answered for it when the command ran.
   */
  close({ staysToCome }: { staysToCome: boolean }): IResult<undefined> {
    if (this.isClosed) return Result.fail(new AccountIsClosed());
    if (staysToCome) return Result.fail(new StayToCome());

    this.#email = null;
    this.#passwordHash = null;
    this.record(AccountClosedEvent.set({ accountId: this._id.value }));
    return Result.ok();
  }

  /** Whether the account closed itself: it has no email and no password, and signs in no more. */
  get isClosed(): boolean {
    return this.#email === null;
  }

  get email(): Email | null {
    return this.#email;
  }

  get passwordHash(): string | null {
    return this.#passwordHash;
  }

  get roles(): AccountRoles {
    return this.#roles;
  }

  toSnapshot(): AccountSnapshot {
    return {
      id: this._id.value,
      email: this.#email?.value ?? null,
      passwordHash: this.#passwordHash,
      roles: this.#roles.value,
      version: this.version,
    };
  }
}
