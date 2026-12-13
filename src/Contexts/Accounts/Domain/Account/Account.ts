import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { AccountClosedEvent } from './AccountClosed';
import { AccountIsDemo, AccountMarkedAsDemoEvent, AccountNotDemo, AccountUnmarkedAsDemoEvent } from './AccountDemo';
import { AccountIsClosed, StayToCome } from './AccountClosureExceptions';
import { AccountRegisteredEvent } from './AccountRegistered';
import { AccountRole, AccountRoles } from './AccountRoles';
import { AccountLanguage, LanguageSetEvent } from './AccountLanguage';
import { TermsAcceptedEvent } from './AccountTerms';
import { AccountWelcomedEvent, EmailNotVerifiedYet, isDay } from './AccountWelcome';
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
  InvalidPasswordResetLink,
  isStoredReset,
  MalformedPasswordResetToken,
  PasswordResetEvent,
  PasswordResetLinkExpired,
  PasswordResetRequestedEvent,
  PendingPasswordReset,
  RESET_REQUEST_INTERVAL_SECONDS,
  RESET_TOKEN_FORMAT,
  sameToken,
} from './PasswordReset';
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
import {
  areRecoveryCodes,
  isStoredRecoveryCodes,
  recoveryCodeHash,
  stepOfCode,
  TWO_FACTOR_SECRET_FORMAT,
  TwoFactorCodeAt,
  TwoFactorCodeUsedEvent,
  TwoFactorDisabledEvent,
  TwoFactorEnabledEvent,
  TwoFactorSecretIssuedEvent,
  TwoFactorSnapshot,
} from './TwoFactor';
import {
  MalformedRecoveryCodes,
  MalformedTwoFactorSecret,
  TwoFactorAlreadyOn,
  TwoFactorNotOn,
  TwoFactorNotStarted,
  TwoFactorRequired,
  WrongTwoFactorCode,
} from './TwoFactorExceptions';
import {
  TraderInformation,
  TraderInformationClearedEvent,
  TraderInformationDeclaredEvent,
  TraderInformationValue,
} from './TraderInformation';
import { NotAHost } from './TraderInformationExceptions';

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
  /** The secret asked for and not yet confirmed, null when none is pending (request 77). */
  twoFactorPendingSecret: string | null;
  /** What is kept while two-factor sign-in is on, null when it is off (request 77). */
  twoFactor: TwoFactorSnapshot | null;
  /** The trader information a professional host declared, null while the host is private (request 78). */
  trader: TraderInformationValue | null;
  /** The language the account reads in, as kept: `en` until it is set (feature 86). Validated by `fromSnapshot`. */
  language: string;
  /** The version of the terms the account accepted last, or null (request 98). */
  termsAccepted: string | null;
  /** Whether an administrator marked it as a demo account: every listing of the host is an example, booked by nobody. */
  demo: boolean;
  /** The link asked for to set a new password, null (or absent, before ADR 128) when none is waiting. */
  passwordReset?: PendingPasswordReset | null;
  /** The day its welcome stamp was stamped (ADR 145), `YYYY-MM-DD`; null (or absent) for an account made before the stamp, until it is stamped. */
  welcomedOn?: string | null;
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
  #pendingTwoFactorSecret: string | null;
  #twoFactor: TwoFactorSnapshot | null;
  #trader: TraderInformation | null;
  #language: AccountLanguage;
  #termsAccepted: string | null;
  #demo = false;
  #passwordReset: PendingPasswordReset | null = null;
  #welcomedOn: string | null = null;

  private constructor(
    id: Id,
    email: Email | null,
    passwordHash: string | null,
    roles: AccountRoles,
    suspended: boolean,
    sessionEpoch: number,
    emailVerified: boolean,
    emailCode: PendingEmailCode | null,
    pendingTwoFactorSecret: string | null,
    twoFactor: TwoFactorSnapshot | null,
    trader: TraderInformation | null,
    language: AccountLanguage,
    termsAccepted: string | null,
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
    this.#pendingTwoFactorSecret = pendingTwoFactorSecret;
    this.#twoFactor = twoFactor;
    this.#trader = trader;
    this.#language = language;
    this.#termsAccepted = termsAccepted;
  }

  /**
   * Makes an account. It reads in `language`, which is `en` unless the sign-up gave one (feature 86); the value object has already
   * checked it, so registering cannot fail for it. Its welcome stamp waits for its email to be verified (ADR 145).
   */
  static register({
    email,
    passwordHash,
    roles,
    language = AccountLanguage.default(),
  }: {
    email: Email;
    passwordHash: string;
    roles: AccountRoles;
    language?: AccountLanguage;
  }): Account {
    const account = new Account(
      Id.generate(),
      email,
      passwordHash,
      roles,
      false,
      0,
      false,
      null,
      null,
      null,
      null,
      language,
      null,
      0,
    );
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
    if (email === null && (snapshot.twoFactor !== null || snapshot.twoFactorPendingSecret !== null)) {
      throw new Error(`Account ${snapshot.id} is closed and keeps two-factor sign-in`);
    }
    if (snapshot.twoFactor !== null && snapshot.twoFactorPendingSecret !== null) {
      throw new Error(`Account ${snapshot.id} is on for two-factor sign-in and holds a pending secret`);
    }
    if (snapshot.twoFactorPendingSecret !== null && !TWO_FACTOR_SECRET_FORMAT.test(snapshot.twoFactorPendingSecret)) {
      throw new Error(`Account ${snapshot.id} holds an invalid two-factor secret`);
    }
    if (snapshot.twoFactor !== null && !isStoredTwoFactor(snapshot.twoFactor)) {
      throw new Error(`Account ${snapshot.id} holds an invalid two-factor sign-in`);
    }
    let trader: TraderInformation | null = null;
    if (snapshot.trader !== null) {
      const parsed = TraderInformation.create(snapshot.trader);
      if (parsed.isFailure()) throw new Error(`Account ${snapshot.id} holds invalid trader information`);
      trader = parsed.data;
    }
    const language = AccountLanguage.create(snapshot.language);
    if (language.isFailure()) throw new Error(`Account ${snapshot.id} holds an invalid language`);
    const passwordReset = snapshot.passwordReset ?? null;
    if (passwordReset !== null && (email === null || !isStoredReset(passwordReset))) {
      throw new Error(`Account ${snapshot.id} holds an invalid password reset`);
    }
    if (typeof snapshot.demo !== 'boolean')
      throw new Error(`Account ${snapshot.id} holds no word on being a demo account`);
    const welcomedOn = snapshot.welcomedOn ?? null;
    if (welcomedOn !== null && !isDay(welcomedOn))
      throw new Error(`Account ${snapshot.id} holds an invalid welcome stamp`);

    const account = new Account(
      new Id(snapshot.id),
      email,
      snapshot.passwordHash,
      roles.data,
      snapshot.suspended,
      snapshot.sessionEpoch,
      snapshot.emailVerified,
      snapshot.emailCode,
      snapshot.twoFactorPendingSecret,
      snapshot.twoFactor,
      trader,
      language.data,
      snapshot.termsAccepted,
      snapshot.version,
    );
    account.#demo = snapshot.demo;
    account.#passwordReset = passwordReset;
    account.#welcomedOn = welcomedOn;
    return account;
  }

  /**
   * The account is given its welcome stamp on `today` (ADR 145), as an account made before the stamp, whose email is verified, is at
   * the next start: an account stamped already keeps the day it was stamped, and nothing is recorded. Refused when the account is
   * closed (its passport is no one's) and while its email is not verified: the stamp comes with the verification.
   */
  welcome({ today }: { today: string }): IResult<undefined> {
    if (!isDay(today)) throw new Error(`An account cannot be welcomed on ${today}`);
    if (this.isClosed) return Result.fail(new AccountIsClosed());
    if (!this.#emailVerified) return Result.fail(new EmailNotVerifiedYet());
    this.#stamp(today);
    return Result.ok();
  }

  /** Stamps the welcome stamp once, on `day`, and records it under a new id, the one its welcome email is sent under. */
  #stamp(day: string): void {
    if (this.#welcomedOn !== null) return;
    this.#welcomedOn = day;
    this.record(AccountWelcomedEvent.set({ id: Id.generate().value, accountId: this._id.value, on: day }));
  }

  /** The day the account's welcome stamp was stamped, `YYYY-MM-DD`, or null until it is (ADR 145). */
  get welcomedOn(): string | null {
    return this.#welcomedOn;
  }

  /**
   * The account sets the language it reads in (feature 86). The value object has checked the tag. Setting the language it reads in
   * already changes nothing and records nothing. Refused when the account is closed.
   */
  setLanguage({ language }: { language: AccountLanguage }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#language.equals(language)) return Result.ok();

    this.#language = language;
    this.record(LanguageSetEvent.set({ accountId: this._id.value, language: language.value }));
    return Result.ok();
  }

  /** The language the account reads its notices in: `en` until it sets one (feature 86). */
  get language(): AccountLanguage {
    return this.#language;
  }

  /**
   * The account accepts a version of the terms (request 98). The handler has checked that it is the current one. Accepting the version
   * it already accepted changes nothing and records nothing. Refused when the account is closed.
   */
  acceptTerms({ version }: { version: string }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#termsAccepted === version) return Result.ok();

    this.#termsAccepted = version;
    this.record(TermsAcceptedEvent.set({ accountId: this._id.value, version }));
    return Result.ok();
  }

  /** The version of the terms the account accepted last, or null (request 98). */
  get termsAccepted(): string | null {
    return this.#termsAccepted;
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
    this.#passwordReset = null;
    this.#pendingTwoFactorSecret = null;
    this.#twoFactor = null;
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
   * An administrator marks a host's account as a demo account: every listing of the host, existing and to come, is an example, which
   * nobody quotes, holds or books. Refused when the account is closed, is not a host's, or is a demo account already.
   */
  markAsDemo({ by, at }: { by: string; at: Date }): IResult<undefined> {
    if (this.isClosed) return Result.fail(new AccountIsClosed());
    if (!this.#roles.has(AccountRole.HOST)) return Result.fail(new NotAHost());
    if (this.#demo) return Result.fail(new AccountIsDemo());

    this.#demo = true;
    this.record(AccountMarkedAsDemoEvent.set({ accountId: this._id.value, by, at: at.toISOString() }));
    return Result.ok();
  }

  /** An administrator removes the demo mark: the host's listings are quoted, held and booked again. Refused when it has none. */
  unmarkAsDemo({ by, at }: { by: string; at: Date }): IResult<undefined> {
    if (!this.#demo) return Result.fail(new AccountNotDemo());

    this.#demo = false;
    this.record(AccountUnmarkedAsDemoEvent.set({ accountId: this._id.value, by, at: at.toISOString() }));
    return Result.ok();
  }

  /** Whether an administrator marked the account as a demo account. */
  get isDemo(): boolean {
    return this.#demo;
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
  }): IResult<string> {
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
    return Result.ok(id);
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
    // The first verified email opens the passport with its welcome stamp, dated that day (ADR 145); a later one changes nothing.
    this.#stamp(at.toISOString().slice(0, 10));
    return Result.ok();
  }

  /**
   * Someone asks for a new password for the account (ADR 128). The port proposed `token`; the aggregate checks its shape and keeps
   * it with the request's id, the instant it was asked for and the one `validForSeconds` after `at` at which it stops being
   * valid, and records the request for Accounts to announce. A link asked for before is replaced, so it no longer works. A
   * request within a minute of the last one changes nothing and answers null: the inbox is not flooded. Refused when the account
   * is closed or suspended, which the caller answers as it answers an unknown email, and when the token is malformed.
   */
  requestPasswordReset({
    token,
    at,
    validForSeconds,
  }: {
    token: string;
    at: Date;
    validForSeconds: number;
  }): IResult<string | null> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#suspended) return Result.fail(new AccountIsSuspended());
    if (!RESET_TOKEN_FORMAT.test(token)) return Result.fail(new MalformedPasswordResetToken());

    const last = this.#passwordReset;
    if (last !== null && at.getTime() - Date.parse(last.requestedAt) < RESET_REQUEST_INTERVAL_SECONDS * 1000) {
      return Result.ok(null);
    }

    const id = Id.generate().value;
    const expiresAt = new Date(at.getTime() + validForSeconds * 1000).toISOString();
    this.#passwordReset = { id, token, requestedAt: at.toISOString(), expiresAt };
    this.record(PasswordResetRequestedEvent.set({ id, accountId: this._id.value, token, expiresAt }));
    return Result.ok(id);
  }

  /**
   * The account's new password, set through the link it was sent (ADR 128). The token must be the one kept, and the link still
   * valid: then the hash is replaced, the link is spent, and the session epoch moves on, so every token issued before is refused.
   * A wrong token, a link used or replaced, or none, is `InvalidPasswordResetLink`; a link past its time is
   * `PasswordResetLinkExpired`. The password itself is the value object's, checked and hashed by the caller before.
   */
  resetPassword({ token, passwordHash, at }: { token: string; passwordHash: string; at: Date }): IResult<undefined> {
    const pending = this.#passwordReset;
    if (this.#email === null || pending === null || !sameToken(token, pending.token)) {
      return Result.fail(new InvalidPasswordResetLink());
    }
    if (at.getTime() >= Date.parse(pending.expiresAt)) return Result.fail(new PasswordResetLinkExpired());

    this.#passwordHash = passwordHash;
    this.#passwordReset = null;
    this.#sessionEpoch += 1;
    this.record(PasswordResetEvent.set({ id: Id.generate().value, accountId: this._id.value, at: at.toISOString() }));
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
    this.#passwordReset = null;
    this.record(EmailChangedEvent.set({ accountId: this._id.value, email: email.value }));
    return Result.ok();
  }

  /**
   * The account asks for a secret to turn two-factor sign-in on (request 77). The port proposed `secret`; the aggregate checks its
   * shape and keeps it as the pending one, which a new request replaces. Refused when the account is closed, two-factor sign-in is
   * on already, or the secret is not 32 base32 characters. Nothing is on until the secret is confirmed.
   */
  startTwoFactor({ secret, at }: { secret: string; at: Date }): IResult<string> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#twoFactor !== null) return Result.fail(new TwoFactorAlreadyOn());
    if (!TWO_FACTOR_SECRET_FORMAT.test(secret)) return Result.fail(new MalformedTwoFactorSecret());

    this.#pendingTwoFactorSecret = secret;
    this.record(TwoFactorSecretIssuedEvent.set({ accountId: this._id.value, at: at.toISOString() }));
    return Result.ok(secret);
  }

  /**
   * The account confirms the pending secret with a code made from it (request 77): the code of the step at `at`, or of a step around
   * it. Two-factor sign-in is then on, the code's step is the last one used, and the account answers the ten recovery codes the
   * port proposed. Refused when the account is closed, is on already, asked for no secret, or the code is wrong.
   */
  confirmTwoFactor({
    code,
    at,
    currentStep,
    recoveryCodes,
    codeAt,
  }: {
    code: string;
    /** When it happens, on Port Ouvert's clock: what is recorded. */
    at: Date;
    /** The step the machine's clock is at: the codes around it are the ones accepted. */
    currentStep: number;
    recoveryCodes: string[];
    codeAt: TwoFactorCodeAt;
  }): IResult<string[]> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (this.#twoFactor !== null) return Result.fail(new TwoFactorAlreadyOn());
    const secret = this.#pendingTwoFactorSecret;
    if (secret === null) return Result.fail(new TwoFactorNotStarted());

    const step = stepOfCode({ code, secret, currentStep, lastStep: null, codeAt });
    if (step === null) return Result.fail(new WrongTwoFactorCode());
    if (!areRecoveryCodes(recoveryCodes)) return Result.fail(new MalformedRecoveryCodes());

    this.#pendingTwoFactorSecret = null;
    this.#twoFactor = { secret, lastStep: step, recoveryCodes: recoveryCodes.map(c => recoveryCodeHash(secret, c)) };
    const accountId = this._id.value;
    const when = at.toISOString();
    this.record(TwoFactorCodeUsedEvent.set({ accountId, purpose: 'confirm', at: when }));
    this.record(TwoFactorEnabledEvent.set({ accountId, at: when }));
    return Result.ok([...recoveryCodes]);
  }

  /**
   * The account turns two-factor sign-in off (request 77) with a code of a step later than the last one used, or with an unused
   * recovery code. Its recovery codes go with it: turning it on again gives new ones. Refused when the account is closed, two-factor
   * sign-in is not on, or neither proof is valid.
   */
  disableTwoFactor({
    code,
    recoveryCode,
    at,
    currentStep,
    codeAt,
  }: {
    code?: string;
    recoveryCode?: string;
    at: Date;
    currentStep: number;
    codeAt: TwoFactorCodeAt;
  }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    const twoFactor = this.#twoFactor;
    if (twoFactor === null) return Result.fail(new TwoFactorNotOn());

    const step =
      code === undefined
        ? null
        : stepOfCode({ code, secret: twoFactor.secret, currentStep, lastStep: twoFactor.lastStep, codeAt });
    const recovered =
      recoveryCode !== undefined && twoFactor.recoveryCodes.includes(recoveryCodeHash(twoFactor.secret, recoveryCode));
    if (step === null && !recovered) return Result.fail(new WrongTwoFactorCode());

    this.#twoFactor = null;
    const accountId = this._id.value;
    const when = at.toISOString();
    if (step !== null) this.record(TwoFactorCodeUsedEvent.set({ accountId, purpose: 'disable', at: when }));
    this.record(TwoFactorDisabledEvent.set({ accountId, at: when }));
    return Result.ok();
  }

  /**
   * The second proof of a sign-in (request 77). With two-factor sign-in on, the account gives a code of a step later than the last
   * one used, which becomes the last one, or an unused recovery code, which is spent. Neither is refused as `TwoFactorRequired`. With
   * it off there is nothing to prove, and the answer is a success that changes nothing.
   */
  proveTwoFactor({
    code,
    recoveryCode,
    at,
    currentStep,
    codeAt,
  }: {
    code?: string;
    recoveryCode?: string;
    at: Date;
    currentStep: number;
    codeAt: TwoFactorCodeAt;
  }): IResult<undefined> {
    const twoFactor = this.#twoFactor;
    if (twoFactor === null) return Result.ok();

    const step =
      code === undefined
        ? null
        : stepOfCode({ code, secret: twoFactor.secret, currentStep, lastStep: twoFactor.lastStep, codeAt });
    if (step !== null) {
      this.#twoFactor = { ...twoFactor, lastStep: step };
      this.record(TwoFactorCodeUsedEvent.set({ accountId: this._id.value, purpose: 'sign-in', at: at.toISOString() }));
      return Result.ok();
    }

    const index =
      recoveryCode === undefined
        ? -1
        : twoFactor.recoveryCodes.indexOf(recoveryCodeHash(twoFactor.secret, recoveryCode));
    if (index >= 0) {
      this.#twoFactor = { ...twoFactor, recoveryCodes: twoFactor.recoveryCodes.filter((_, i) => i !== index) };
      return Result.ok();
    }
    return Result.fail(new TwoFactorRequired());
  }

  /**
   * The host declares its trader information (request 78): the business it trades as, replacing what it declared before. Refused
   * when the account is closed, and when it is not a host: a traveller has no trader information. The values are the value
   * object's, already checked, so the only refusals left are these two.
   */
  declareTraderInformation({ trader }: { trader: TraderInformation }): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (!this.#roles.has(AccountRole.HOST)) return Result.fail(new NotAHost());

    this.#trader = trader;
    this.record(TraderInformationDeclaredEvent.set({ accountId: this._id.value }));
    return Result.ok();
  }

  /**
   * The host clears its trader information (request 78), and is a private host again. Clearing what is not there changes nothing and
   * records nothing. Refused when the account is closed, and when it is not a host, as declaring is.
   */
  clearTraderInformation(): IResult<undefined> {
    if (this.#email === null) return Result.fail(new AccountIsClosed());
    if (!this.#roles.has(AccountRole.HOST)) return Result.fail(new NotAHost());
    if (this.#trader === null) return Result.ok();

    this.#trader = null;
    this.record(TraderInformationClearedEvent.set({ accountId: this._id.value }));
    return Result.ok();
  }

  /** The trader information the host declared, or `null` while it is private (request 78). */
  get traderInformation(): TraderInformation | null {
    return this.#trader;
  }

  /** Whether the account closed itself: it has no email and no password, and signs in no more. */
  get isClosed(): boolean {
    return this.#email === null;
  }

  /** Whether two-factor sign-in is on: false until a secret is confirmed, and false again once it is turned off (request 77). */
  get twoFactorEnabled(): boolean {
    return this.#twoFactor !== null;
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
      twoFactorPendingSecret: this.#pendingTwoFactorSecret,
      twoFactor:
        this.#twoFactor === null ? null : { ...this.#twoFactor, recoveryCodes: [...this.#twoFactor.recoveryCodes] },
      trader: this.#trader === null ? null : { ...this.#trader.value },
      language: this.#language.value,
      termsAccepted: this.#termsAccepted,
      demo: this.#demo,
      passwordReset: this.#passwordReset === null ? null : { ...this.#passwordReset },
      welcomedOn: this.#welcomedOn,
      version: this.version,
    };
  }
}

/** Two-factor sign-in as kept: a secret of the right shape, a last step that is a whole number, and recovery codes not yet spent. */
function isStoredTwoFactor(twoFactor: TwoFactorSnapshot): boolean {
  return (
    TWO_FACTOR_SECRET_FORMAT.test(twoFactor.secret) &&
    (twoFactor.lastStep === null || (Number.isInteger(twoFactor.lastStep) && twoFactor.lastStep >= 0)) &&
    isStoredRecoveryCodes(twoFactor.recoveryCodes)
  );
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
