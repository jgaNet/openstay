import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountClosedEvent } from './AccountClosed';
import { AccountIsClosed, StayToCome } from './AccountClosureExceptions';
import { AccountRegisteredEvent } from './AccountRegistered';
import { AccountRoles } from './AccountRoles';
import {
  AccountIsSuspended,
  AccountNotSuspended,
  AccountReinstatedEvent,
  AccountSuspendedEvent,
  CannotSuspendOwnAccount,
  isAdministrativeText,
  NoteLength,
  ReasonLength,
} from './AccountSuspension';

export interface AccountSnapshot {
  id: string;
  /** Null once the account is closed: its email is then free for a new account (ADR 52). */
  email: string | null;
  /** Null once the account is closed. */
  passwordHash: string | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  roles: string[];
  /** Whether an administrator suspended it: it signs in no more, and its tokens are refused (request 66). */
  suspended: boolean;
  /** Moved on by each suspension and each reinstatement: a token holds the one it was issued at (ADR 68). */
  sessionEpoch: number;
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
 *
 * An administrator suspends it and reinstates it (request 66, ADR 68): while suspended it signs in no more. Each change moves
 * the session epoch on, so every token issued before is refused from then on.
 */
export class Account extends AggregateRoot {
  #email: Email | null;
  #passwordHash: string | null;
  readonly #roles: AccountRoles;
  #suspended: boolean;
  #sessionEpoch: number;

  private constructor(
    id: Id,
    email: Email | null,
    passwordHash: string | null,
    roles: AccountRoles,
    suspended: boolean,
    sessionEpoch: number,
    version: number,
  ) {
    super(id, version);
    this.#email = email;
    this.#passwordHash = passwordHash;
    this.#roles = roles;
    this.#suspended = suspended;
    this.#sessionEpoch = sessionEpoch;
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
    const account = new Account(Id.generate(), email, passwordHash, roles, false, 0, 0);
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
    if (snapshot.suspended && email === null) throw new Error(`Account ${snapshot.id} is closed and suspended`);
    if (!Number.isInteger(snapshot.sessionEpoch) || snapshot.sessionEpoch < 0) {
      throw new Error(`Account ${snapshot.id} holds an invalid session epoch`);
    }

    return new Account(
      new Id(snapshot.id),
      email,
      snapshot.passwordHash,
      roles.data,
      snapshot.suspended,
      snapshot.sessionEpoch,
      snapshot.version,
    );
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

  /**
   * An administrator suspends the account (request 66): it signs in no more and its tokens are refused. Refused when the
   * account is closed, suspended already, is the administrator's own, or the reason is not 1 to 500 characters.
   */
  suspend({ by, reason, at = new Date() }: { by: string; reason: string; at?: Date }): IResult<undefined> {
    if (!isAdministrativeText(reason)) return Result.fail(new ReasonLength());
    if (this.isClosed) return Result.fail(new AccountIsClosed());
    if (this.#suspended) return Result.fail(new AccountIsSuspended());
    if (by === this._id.value) return Result.fail(new CannotSuspendOwnAccount());

    this.#suspended = true;
    this.#sessionEpoch += 1;
    this.record(AccountSuspendedEvent.set({ accountId: this._id.value, reason, by, at: at.toISOString() }));
    return Result.ok();
  }

  /**
   * An administrator reinstates a suspended account (request 66). Refused when it is closed, or not suspended. `by` and `at` are
   * kept by the audit log (request 67); the time is a parameter, so the same state and command decide the same way.
   */
  reinstate({ by, note, at = new Date() }: { by: string; note: string; at?: Date }): IResult<undefined> {
    if (!isAdministrativeText(note)) return Result.fail(new NoteLength());
    if (this.isClosed) return Result.fail(new AccountIsClosed());
    if (!this.#suspended) return Result.fail(new AccountNotSuspended());

    this.#suspended = false;
    this.#sessionEpoch += 1;
    this.record(AccountReinstatedEvent.set({ accountId: this._id.value, note, by, at: at.toISOString() }));
    return Result.ok();
  }

  /** Whether the account closed itself: it has no email and no password, and signs in no more. */
  get isClosed(): boolean {
    return this.#email === null;
  }

  get isSuspended(): boolean {
    return this.#suspended;
  }

  get sessionEpoch(): number {
    return this.#sessionEpoch;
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
      suspended: this.#suspended,
      sessionEpoch: this.#sessionEpoch,
      version: this.version,
    };
  }
}
