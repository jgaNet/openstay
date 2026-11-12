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
import {
  EMAIL_CODE_FORMAT,
  EmailChangedEvent,
  EmailVerificationRequestedEvent,
  EmailVerifiedEvent,
  PendingEmailCode,
  WRONG_CODE_LIMIT,
} from './EmailVerification';
import {
  EmailAlreadyVerified,
  EmailCodeExpired,
  MalformedEmailCode,
  NoValidEmailCode,
  WrongEmailCode,
} from './EmailVerificationExceptions';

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
  /** Whether the email is verified: its owner had a code sent to it and gave the code back (request 76). */
  emailVerified: boolean;
  /** The code asked for and not yet spent, expired or replaced; null when there is none (request 76). */
  emailCode: PendingEmailCode | null;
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
 *
 * It verifies its email (request 76): it asks for a code, which the aggregate keeps with the time it stops being valid and
 * the wrong codes given to it, and it is verified by giving the code back. A new email is not verified, and a code asked for
 * before it no longer works.
 */
export class Account extends AggregateRoot {
  #email: Email | null;
  #passwordHash: string | null;
  readonly #roles: AccountRoles;
  #suspended: boolean;
  #sessionEpoch: number;
  #emailVerified: boolean;
  #emailCode: PendingEmailCode | null;

  private constructor(
    id: Id,
    email: Email | null,
    passwordHash: string | null,
    roles: AccountRoles,
    suspended: boolean,
    sessionEpoch: number,
    emailVerified: boolean,
    emailCode: PendingEmailCode | null,
    version: number,
  ) {
    super(id, version);
    this.#email = email;
    this.#passwordHash = passwordHash;
    this.#roles = roles;
    this.#suspended = suspended;
    this.#sessionEpoch = sessionEpoch;
    this.#emailVerified = emailVerified;
    this.#emailCode = emailCode;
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
    const account = new Account(Id.generate(), email, passwordHash, roles, false, 0, false, null, 0);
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
    if (email === null && (snapshot.emailVerified || snapshot.emailCode !== null)) {
      throw new Error(`Account ${snapshot.id} is closed and keeps an email verification`);
    }
    if (snapshot.emailCode !== null && !isStoredCode(snapshot.emailCode)) {
      throw new Error(`Account ${snapshot.id} holds an invalid email code`);
    }

    return new Account(
      new Id(snapshot.id),
      email,
      snapshot.passwordHash,
      roles.data,
      snapshot.suspended,
      snapshot.sessionEpoch,
      snapshot.emailVerified,
      snapshot.emailCode,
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
    this.#emailVerified = false;
    this.#emailCode = null;
    this.record(AccountClosedEvent.set({ accountId: this._id.value }));
    return Result.ok();
  }

  /**
   * An administrator suspends the account (request 66): it signs in no more and its tokens are refused. Refused when the
   * account is closed, suspended already, is the administrator's own, or the reason is not 1 to 500 characters.
   */
  suspend({ by, reason, at }: { by: string; reason: string; at: Date }): IResult<undefined> {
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
  reinstate({ by, note, at }: { by: string; note: string; at: Date }): IResult<undefined> {
    if (!isAdministrativeText(note)) return Result.fail(new NoteLength());
    if (this.isClosed) return Result.fail(new AccountIsClosed());
    if (!this.#suspended) return Result.fail(new AccountNotSuspended());

    this.#suspended = false;
    this.#sessionEpoch += 1;
    this.record(AccountReinstatedEvent.set({ accountId: this._id.value, note, by, at: at.toISOString() }));
    return Result.ok();
  }

  /**
   * The account asks for a code to verify its email (request 76). The port proposed `code`; the aggregate checks its shape, keeps
   * it with the request's id, and the instant `validForSeconds` after `at` at which it stops being valid, and records the request
   * for Accounts to announce. A code asked for before is replaced, so it no longer works. Refused when the account is closed, its
   * email is verified already, or the code is not six digits. The id is made here: identity is the domain's, the code is not.
   */
  requestEmailVerification({
    code,
    at,
    validForSeconds,
  }: {
    code: string;
    at: Date;
    validForSeconds: number;
  }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#emailVerified) return Result.fail(new EmailAlreadyVerified());
    if (!EMAIL_CODE_FORMAT.test(code)) return Result.fail(new MalformedEmailCode());

    const id = Id.generate().value;
    this.#emailCode = {
      id,
      code,
      expiresAt: new Date(at.getTime() + validForSeconds * 1000).toISOString(),
      wrongCodes: 0,
    };
    this.record(EmailVerificationRequestedEvent.set({ id, accountId: this._id.value, email: this.#email.value, code }));
    return Result.ok();
  }

  /**
   * The account gives back the code it was sent (request 76). The right code, while it is still valid, verifies the email and spends
   * the code. A wrong code is refused and counts: the fifth spends the code, and from then on even the right one is refused (no
   * valid code). An expired code, or none, is refused. A wrong code moves the count on, and the caller saves the account
   * whatever the answer, so the count is kept; the refusal is what the caller reports.
   */
  verifyEmail({ code, at }: { code: string; at: Date }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());

    const pending = this.#emailCode;
    if (pending === null) return Result.fail(new NoValidEmailCode());
    if (at.getTime() >= Date.parse(pending.expiresAt)) return Result.fail(new EmailCodeExpired());

    if (code !== pending.code) {
      const wrongCodes = pending.wrongCodes + 1;
      this.#emailCode = wrongCodes >= WRONG_CODE_LIMIT ? null : { ...pending, wrongCodes };
      return Result.fail(new WrongEmailCode());
    }

    this.#emailVerified = true;
    this.#emailCode = null;
    this.record(EmailVerifiedEvent.set({ accountId: this._id.value, email: this.#email.value, at: at.toISOString() }));
    return Result.ok();
  }

  /**
   * The account changes its email (request 76). The address is the value object's, already checked; the one another account
   * uses is the handler's to refuse. A new address is not verified, and a code asked for before no longer works. The same address
   * again changes nothing, so a verified email stays verified.
   */
  changeEmail({ email }: { email: Email }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#email.value === email.value) return Result.ok();

    this.#email = email;
    this.#emailVerified = false;
    this.#emailCode = null;
    this.record(EmailChangedEvent.set({ accountId: this._id.value, email: email.value }));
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

  /** Whether the email is verified: false until its owner gives back the code sent to it, and false again once it changes. */
  get emailVerified(): boolean {
    return this.#emailVerified;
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
      emailVerified: this.#emailVerified,
      emailCode: this.#emailCode,
      version: this.version,
    };
  }
}

/** A stored code is what the aggregate keeps: six digits, a time it stops at, and fewer wrong codes than the limit. */
function isStoredCode(code: PendingEmailCode): boolean {
  return (
    EMAIL_CODE_FORMAT.test(code.code) &&
    !Number.isNaN(Date.parse(code.expiresAt)) &&
    Number.isInteger(code.wrongCodes) &&
    code.wrongCodes >= 0 &&
    code.wrongCodes < WRONG_CODE_LIMIT
  );
}
