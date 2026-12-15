import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountClosedEvent } from './AccountClosed';
import { EmailChangedEvent, EmailVerificationRequestedEvent, EmailVerifiedEvent } from './EmailVerification';
import {
  EmailAlreadyVerified,
  EmailCodeExpired,
  MalformedEmailCode,
  NoValidEmailCode,
  WrongEmailCode,
} from './EmailVerificationExceptions';
import { AccountRoles } from './AccountRoles';

const at = new Date('2026-11-12T10:00:00.000Z');
const TTL = 900;

function registered(email = 'alice@example.com'): Account {
  return Account.register({
    email: Email.create(email).data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(['traveller']).data!,
  });
}

/** `minutes` minutes after `at`: a new code is sent a minute after the last one at the soonest (ADR 155). */
const minutesLater = (minutes: number) => new Date(at.getTime() + minutes * 60_000);

/** The account changes its email, the person proved with the right password (ADR 155). */
const changeTo = (account: Account, email: string) =>
  account.changeEmail({
    email: Email.create(email).data!,
    passwordMatches: true,
    at,
    currentStep: 0,
    codeAt: () => '',
  });

function requested(account: Account, code = '123456', now = at): void {
  expect(account.requestEmailVerification({ code, at: now, validForSeconds: TTL }).isSuccess()).toBe(true);
}

describe('Account email verification', () => {
  it('starts unverified, with no code asked for', () => {
    const account = registered();
    expect(account.emailVerified).toBe(false);
    expect(account.toSnapshot()).toMatchObject({ emailVerified: false, emailCode: null });
  });

  it('asks for a code: keeps it until the TTL runs out, and records the request with the account, address and code', () => {
    const account = registered();
    account.pullDomainEvents();

    requested(account, '000042');
    const [event] = account.pullDomainEvents() as EmailVerificationRequestedEvent[];

    expect(event).toBeInstanceOf(EmailVerificationRequestedEvent);
    expect(event.payload).toEqual({
      id: expect.any(String),
      accountId: account._id.value,
      email: 'alice@example.com',
      code: '000042',
    });
    expect(account.toSnapshot().emailCode).toEqual({
      id: event.payload.id,
      code: '000042',
      expiresAt: new Date(at.getTime() + TTL * 1000).toISOString(),
      wrongCodes: 0,
    });
  });

  it('makes a new id for each request, and a new request replaces the code before it', () => {
    const account = registered();
    requested(account, '111111');
    const first = account.toSnapshot().emailCode!.id;
    requested(account, '222222', minutesLater(1));

    expect(account.toSnapshot().emailCode!.id).not.toBe(first);
    expect(account.toSnapshot().emailCode!.code).toBe('222222');
  });

  it('refuses a code the port proposed that is not six digits', () => {
    const account = registered();
    expect(account.requestEmailVerification({ code: '12345', at, validForSeconds: TTL }).error).toBeInstanceOf(
      MalformedEmailCode,
    );
    expect(account.toSnapshot().emailCode).toBeNull();
  });

  it('verifies with the right code while it is valid, and spends it', () => {
    const account = registered();
    requested(account, '654321');
    account.pullDomainEvents();

    const verified = account.verifyEmail({ code: '654321', at: new Date(at.getTime() + 60_000) });
    const [event] = account.pullDomainEvents() as EmailVerifiedEvent[];

    expect(verified.isSuccess()).toBe(true);
    expect(event).toBeInstanceOf(EmailVerifiedEvent);
    expect(account.emailVerified).toBe(true);
    expect(account.toSnapshot().emailCode).toBeNull();
    expect(account.verifyEmail({ code: '654321', at }).error).toBeInstanceOf(NoValidEmailCode);
  });

  it('refuses a code once it is expired, even the right one', () => {
    const account = registered();
    requested(account, '654321');
    const expired = new Date(at.getTime() + TTL * 1000);

    expect(account.verifyEmail({ code: '654321', at: expired }).error).toBeInstanceOf(EmailCodeExpired);
    expect(account.emailVerified).toBe(false);
  });

  it('refuses a verification when no code is asked for', () => {
    const account = registered();
    expect(account.verifyEmail({ code: '000000', at }).error).toBeInstanceOf(NoValidEmailCode);
  });

  it('counts the wrong codes, and the fifth spends the code: even the right one is refused after it', () => {
    const account = registered();
    requested(account, '777777');

    for (let wrong = 1; wrong <= 4; wrong++) {
      expect(account.verifyEmail({ code: '000000', at }).error).toBeInstanceOf(WrongEmailCode);
      expect(account.toSnapshot().emailCode!.wrongCodes).toBe(wrong);
    }
    expect(account.verifyEmail({ code: '000000', at }).error).toBeInstanceOf(WrongEmailCode);
    expect(account.toSnapshot().emailCode).toBeNull();

    expect(account.verifyEmail({ code: '777777', at }).error).toBeInstanceOf(NoValidEmailCode);
    expect(account.emailVerified).toBe(false);
  });

  it('a new request makes the spent code good again, with no wrong codes counted', () => {
    const account = registered();
    requested(account, '777777');
    for (let wrong = 0; wrong < 5; wrong++) account.verifyEmail({ code: '000000', at });

    requested(account, '888888', minutesLater(1));
    expect(account.toSnapshot().emailCode!.wrongCodes).toBe(0);
    expect(account.verifyEmail({ code: '888888', at: minutesLater(1) }).isSuccess()).toBe(true);
  });

  it('refuses a request once the email is verified', () => {
    const account = registered();
    requested(account, '123456');
    account.verifyEmail({ code: '123456', at });

    expect(account.requestEmailVerification({ code: '999999', at, validForSeconds: TTL }).error).toBeInstanceOf(
      EmailAlreadyVerified,
    );
  });

  it('changes a verified email to an unverified one', () => {
    const account = registered();
    requested(account, '123456');
    account.verifyEmail({ code: '123456', at });
    expect(changeTo(account, 'new@example.com').isSuccess()).toBe(true);
    expect(account.emailVerified).toBe(false);
  });

  it('changes the email, and a code asked for before the change no longer works', () => {
    const account = registered();
    requested(account, '123456');
    requested(account, '424242', minutesLater(1));
    account.pullDomainEvents();

    expect(changeTo(account, 'New@Example.com').isSuccess()).toBe(true);
    const [event] = account.pullDomainEvents() as EmailChangedEvent[];

    expect(event).toBeInstanceOf(EmailChangedEvent);
    expect(event.payload).toEqual({
      id: expect.any(String),
      accountId: account._id.value,
      email: 'new@example.com',
      previousEmail: 'alice@example.com',
      at: at.toISOString(),
    });
    expect(account.emailVerified).toBe(false);
    expect(account.toSnapshot().emailCode).toBeNull();
    expect(account.verifyEmail({ code: '424242', at }).error).toBeInstanceOf(NoValidEmailCode);
  });

  it('changing to the same address changes nothing, so a verified email stays verified', () => {
    const account = registered('alice@example.com');
    requested(account, '123456');
    account.verifyEmail({ code: '123456', at });
    account.pullDomainEvents();

    expect(changeTo(account, 'ALICE@example.com').isSuccess()).toBe(true);
    expect(account.emailVerified).toBe(true);
    expect(account.pullDomainEvents()).toEqual([]);
  });

  it('a closed account is refused every email change, and keeps no verification', () => {
    const account = registered();
    requested(account, '123456');
    account.pullDomainEvents();
    account.close({ staysToCome: false });
    expect(account.pullDomainEvents()[0]).toBeInstanceOf(AccountClosedEvent);

    expect(account.toSnapshot()).toMatchObject({ emailVerified: false, emailCode: null });
    expect(changeTo(account, 'x@example.com').isFailure()).toBe(true);
    expect(account.requestEmailVerification({ code: '123456', at, validForSeconds: TTL }).isFailure()).toBe(true);
  });
});
