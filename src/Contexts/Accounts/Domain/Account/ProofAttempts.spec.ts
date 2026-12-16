import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountRoles } from './AccountRoles';
import { EmailChangedEvent } from './EmailVerification';
import { NoValidEmailCode, WrongEmailCode } from './EmailVerificationExceptions';
import {
  EmailCodeAskedTooSoon,
  EmailVerificationLocked,
  TooManyEmailCodes,
  TooManyWrongProofs,
  WrongPassword,
} from './ProofAttempts';
import { SessionsEndedEvent } from './SessionsEnded';
import { stepAt } from './TwoFactor';
import { TwoFactorRequired, WrongTwoFactorCode } from './TwoFactorExceptions';

const AT = new Date('2026-11-12T10:00:00.000Z');
const TTL = 900;
const STEP = stepAt(AT);
const SECRET = 'K'.repeat(32);
const RECOVERY_CODES = Array.from({ length: 10 }, (_, i) => `AAAAAAAAA${'ABCDEFGHIJ'[i]}`);
const codeAt = (_secret: string, step: number) => String(step % 1_000_000).padStart(6, '0');
const seconds = (n: number) => new Date(AT.getTime() + n * 1000);
const minutes = (n: number) => seconds(n * 60);

function registered(): Account {
  return Account.register({
    email: Email.create('alice@example.com').data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(['traveller']).data!,
  });
}

function withTwoFactor(): Account {
  const account = registered();
  account.startTwoFactor({ secret: SECRET, at: AT });
  const on = account.confirmTwoFactor({
    code: codeAt(SECRET, STEP),
    at: AT,
    currentStep: STEP,
    recoveryCodes: RECOVERY_CODES,
    codeAt,
  });
  expect(on.isSuccess()).toBe(true);
  return account;
}

const ask = (account: Account, at: Date, code = '123456') =>
  account.requestEmailVerification({ code, at, validForSeconds: TTL });

describe('Account: the codes sent to its email are counted by account (ADR 155)', () => {
  it('sends a new code a minute after the last one at the soonest', () => {
    const account = registered();
    expect(ask(account, AT).isSuccess()).toBe(true);

    expect(ask(account, seconds(59)).error).toBeInstanceOf(EmailCodeAskedTooSoon);
    expect(ask(account, seconds(60)).isSuccess()).toBe(true);
  });

  it('sends ten codes a day at most, and ten more the next day', () => {
    const account = registered();
    for (let sent = 0; sent < 10; sent++) expect(ask(account, minutes(sent)).isSuccess()).toBe(true);

    expect(ask(account, minutes(10)).error).toBeInstanceOf(TooManyEmailCodes);
    expect(ask(account, new Date('2026-11-13T00:00:00.000Z')).isSuccess()).toBe(true);
  });

  it('counts the wrong codes across codes: from the twentieth of a day, even the right code is refused until the next day', () => {
    const account = registered();
    for (let code = 0; code < 4; code++) {
      expect(ask(account, minutes(code), '777777').isSuccess()).toBe(true);
      for (let wrong = 0; wrong < 5; wrong++) {
        expect(account.verifyEmail({ code: '000000', at: minutes(code) }).error).toBeInstanceOf(WrongEmailCode);
      }
      // The fifth wrong code spends the code; the twentieth of the day locks the verification itself.
      expect(account.verifyEmail({ code: '777777', at: minutes(code) }).error).toBeInstanceOf(
        code < 3 ? NoValidEmailCode : EmailVerificationLocked,
      );
    }

    expect(ask(account, minutes(5)).error).toBeInstanceOf(EmailVerificationLocked);
    expect(account.verifyEmail({ code: '777777', at: minutes(5) }).error).toBeInstanceOf(EmailVerificationLocked);

    const tomorrow = new Date('2026-11-13T08:00:00.000Z');
    expect(ask(account, tomorrow, '888888').isSuccess()).toBe(true);
    expect(account.verifyEmail({ code: '888888', at: tomorrow }).isSuccess()).toBe(true);
  });

  it('keeps its counts through storage, and refuses a corrupted count', () => {
    const account = registered();
    ask(account, AT);
    account.verifyEmail({ code: '000000', at: AT });
    const snapshot = account.toSnapshot();
    expect(snapshot.emailCodeTally).toEqual({ day: '2026-11-12', sent: 1, lastAt: AT.toISOString(), wrong: 1 });

    expect(ask(Account.fromSnapshot(snapshot), seconds(30)).error).toBeInstanceOf(EmailCodeAskedTooSoon);
    expect(() =>
      Account.fromSnapshot({ ...snapshot, emailCodeTally: { ...snapshot.emailCodeTally!, sent: -1 } }),
    ).toThrow();
    expect(
      Account.fromSnapshot({ ...snapshot, emailCodeTally: undefined, wrongProofs: undefined }).toSnapshot(),
    ).toMatchObject({ emailCodeTally: null, wrongProofs: [] });
  });
});

describe('Account: proving it again, to turn two-factor sign-in off (ADR 155)', () => {
  it('asks for the password beside the code, and counts a wrong password', () => {
    const account = withTwoFactor();
    const epoch = account.sessionEpoch;
    const off = { code: codeAt(SECRET, STEP + 1), at: AT, currentStep: STEP + 1, codeAt };

    expect(account.disableTwoFactor({ ...off, passwordMatches: false }).error).toBeInstanceOf(WrongPassword);
    expect(account.twoFactorEnabled).toBe(true);
    expect(account.toSnapshot().wrongProofs).toEqual([AT.toISOString()]);

    expect(account.disableTwoFactor({ ...off, passwordMatches: true }).isSuccess()).toBe(true);
    expect(account.twoFactorEnabled).toBe(false);
    expect(account.sessionEpoch).toBe(epoch + 1);
    expect(account.toSnapshot().wrongProofs).toEqual([]);
  });

  it('refuses every proof, even right, once five were wrong within a quarter of an hour', () => {
    const account = withTwoFactor();
    for (let wrong = 0; wrong < 5; wrong++) {
      const refused = account.disableTwoFactor({
        passwordMatches: wrong % 2 === 0,
        code: '000001',
        at: minutes(wrong),
        currentStep: STEP,
        codeAt,
      });
      expect(refused.error).toBeInstanceOf(wrong % 2 === 0 ? WrongTwoFactorCode : WrongPassword);
    }

    const right = { passwordMatches: true, recoveryCode: RECOVERY_CODES[0], currentStep: STEP, codeAt };
    expect(account.disableTwoFactor({ ...right, at: minutes(14) }).error).toBeInstanceOf(TooManyWrongProofs);
    expect(account.disableTwoFactor({ ...right, at: minutes(15) }).isSuccess()).toBe(true);
  });

  it('counts the wrong codes given to confirm a secret too, and ends every other session once it is on', () => {
    const account = registered();
    const epoch = account.sessionEpoch;
    account.startTwoFactor({ secret: SECRET, at: AT });
    const confirm = (code: string, at: Date) =>
      account.confirmTwoFactor({ code, at, currentStep: STEP, recoveryCodes: RECOVERY_CODES, codeAt });

    for (let wrong = 0; wrong < 5; wrong++) expect(confirm('000001', AT).error).toBeInstanceOf(WrongTwoFactorCode);
    expect(confirm(codeAt(SECRET, STEP), AT).error).toBeInstanceOf(TooManyWrongProofs);

    expect(confirm(codeAt(SECRET, STEP), minutes(16)).isSuccess()).toBe(true);
    expect(account.sessionEpoch).toBe(epoch + 1);
  });
});

describe('Account: proving it again, to change its email (ADR 155)', () => {
  const to = Email.create('new@example.com').data!;

  it('refuses a wrong password, counted, and changes nothing', () => {
    const account = registered();
    const changed = account.changeEmail({ email: to, passwordMatches: false, at: AT, currentStep: STEP, codeAt });

    expect(changed.error).toBeInstanceOf(WrongPassword);
    expect(account.email?.value).toBe('alice@example.com');
    expect(account.toSnapshot().wrongProofs).toHaveLength(1);
  });

  it('asks for a code with two-factor sign-in on: none is required, not counted; a wrong one is counted', () => {
    const account = withTwoFactor();
    const proof = { email: to, passwordMatches: true, at: AT, currentStep: STEP + 1, codeAt };

    expect(account.changeEmail(proof).error).toBeInstanceOf(TwoFactorRequired);
    expect(account.toSnapshot().wrongProofs).toEqual([]);
    expect(account.changeEmail({ ...proof, code: '000001' }).error).toBeInstanceOf(WrongTwoFactorCode);
    expect(account.toSnapshot().wrongProofs).toHaveLength(1);
    expect(account.email?.value).toBe('alice@example.com');
  });

  it('changes it with the right proofs: every session ends, the code is spent, and the old address is carried', () => {
    const account = withTwoFactor();
    const epoch = account.sessionEpoch;
    account.pullDomainEvents();
    const code = codeAt(SECRET, STEP + 1);
    const proof = { email: to, passwordMatches: true, code, at: AT, currentStep: STEP + 1, codeAt };

    expect(account.changeEmail(proof).isSuccess()).toBe(true);
    expect(account.sessionEpoch).toBe(epoch + 1);
    const [event] = account.pullDomainEvents() as EmailChangedEvent[];
    expect(event.payload).toMatchObject({ email: 'new@example.com', previousEmail: 'alice@example.com' });

    const again = account.changeEmail({ ...proof, email: Email.create('third@example.com').data! });
    expect(again.error).toBeInstanceOf(WrongTwoFactorCode);
  });
});

describe('Account: its sessions (ADR 155)', () => {
  it('ends every session at the person’s word, and refuses a closed account', () => {
    const account = registered();
    account.pullDomainEvents();

    expect(account.endSessions({ at: AT }).isSuccess()).toBe(true);
    expect(account.sessionEpoch).toBe(1);
    expect(account.pullDomainEvents()[0]).toBeInstanceOf(SessionsEndedEvent);

    account.close({ staysToCome: false });
    expect(account.sessionEpoch).toBe(2);
    expect(account.endSessions({ at: AT }).isFailure()).toBe(true);
  });
});
