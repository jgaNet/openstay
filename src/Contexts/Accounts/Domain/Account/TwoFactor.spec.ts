import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountRoles } from './AccountRoles';
import { recoveryCodeHash, stepAt } from './TwoFactor';
import {
  MalformedRecoveryCodes,
  MalformedTwoFactorSecret,
  TwoFactorAlreadyOn,
  TwoFactorNotOn,
  TwoFactorNotStarted,
  TwoFactorRequired,
  WrongTwoFactorCode,
} from './TwoFactorExceptions';

const AT = new Date('2026-11-12T10:00:00.000Z');
const STEP = stepAt(AT);
const SECRET = 'K'.repeat(32);
const RECOVERY_CODES = Array.from({ length: 10 }, (_, i) => `AAAAAAAAA${'ABCDEFGHIJ'[i]}`);

/** A code that is a function of the step alone, so the rules are tested without the HMAC. */
const codeAt = (_secret: string, step: number) => String(step % 1_000_000).padStart(6, '0');
const codeOf = (step: number) => codeAt(SECRET, step);

function signedUp(): Account {
  return Account.register({
    email: Email.create('two-factor@example.com').data as Email,
    passwordHash: 'hash',
    roles: AccountRoles.create(['traveller']).data as AccountRoles,
  });
}

/** An account with two-factor sign-in on, its secret confirmed at the step of AT. */
function enabled(): Account {
  const account = signedUp();
  account.startTwoFactor({ secret: SECRET, at: AT });
  const confirmed = account.confirmTwoFactor({
    code: codeOf(STEP),
    at: AT,
    currentStep: STEP,
    recoveryCodes: RECOVERY_CODES,
    codeAt,
  });
  expect(confirmed.isSuccess()).toBe(true);
  return account;
}

describe('Account: asking for a secret', () => {
  it('keeps a malformed secret out', () => {
    const result = signedUp().startTwoFactor({ secret: 'short', at: AT });
    expect(result.isFailure() && result.error).toBeInstanceOf(MalformedTwoFactorSecret);
  });

  it('is not on until the secret is confirmed, and asking again replaces the pending one', () => {
    const account = signedUp();
    account.startTwoFactor({ secret: SECRET, at: AT });
    account.startTwoFactor({ secret: 'L'.repeat(32), at: AT });
    expect(account.twoFactorEnabled).toBe(false);

    const confirmed = account.confirmTwoFactor({
      code: codeAt('L'.repeat(32), STEP),
      at: AT,
      currentStep: STEP,
      recoveryCodes: RECOVERY_CODES,
      codeAt,
    });
    expect(confirmed.isSuccess()).toBe(true);
    expect(account.toSnapshot().twoFactor?.secret).toBe('L'.repeat(32));
  });

  it('is refused while two-factor sign-in is on', () => {
    const result = enabled().startTwoFactor({ secret: 'L'.repeat(32), at: AT });
    expect(result.isFailure() && result.error).toBeInstanceOf(TwoFactorAlreadyOn);
  });
});

describe('Account: confirming the secret', () => {
  it('is refused with no secret asked for, and with a wrong code', () => {
    const none = signedUp().confirmTwoFactor({
      code: codeOf(STEP),
      at: AT,
      currentStep: STEP,
      recoveryCodes: RECOVERY_CODES,
      codeAt,
    });
    expect(none.isFailure() && none.error).toBeInstanceOf(TwoFactorNotStarted);

    const account = signedUp();
    account.startTwoFactor({ secret: SECRET, at: AT });
    const wrong = account.confirmTwoFactor({
      code: '000001',
      at: AT,
      currentStep: STEP,
      recoveryCodes: RECOVERY_CODES,
      codeAt,
    });
    expect(wrong.isFailure() && wrong.error).toBeInstanceOf(WrongTwoFactorCode);
    expect(account.twoFactorEnabled).toBe(false);
  });

  it('turns it on with a code of the step around now, and answers the recovery codes', () => {
    const account = signedUp();
    account.startTwoFactor({ secret: SECRET, at: AT });
    const confirmed = account.confirmTwoFactor({
      code: codeOf(STEP + 1),
      at: AT,
      currentStep: STEP,
      recoveryCodes: RECOVERY_CODES,
      codeAt,
    });
    expect(confirmed.data).toEqual(RECOVERY_CODES);
    expect(account.twoFactorEnabled).toBe(true);
  });

  it('refuses recovery codes that are not ten different codes', () => {
    const account = signedUp();
    account.startTwoFactor({ secret: SECRET, at: AT });
    const result = account.confirmTwoFactor({
      code: codeOf(STEP),
      at: AT,
      currentStep: STEP,
      recoveryCodes: [...RECOVERY_CODES.slice(1), RECOVERY_CODES[0].replace(/A/g, 'B')].slice(0, 9),
      codeAt,
    });
    expect(result.isFailure() && result.error).toBeInstanceOf(MalformedRecoveryCodes);
  });
});

describe('Account: a code is used once', () => {
  it('refuses the code of the step it was used at, and of any earlier step', () => {
    const account = enabled();
    const proved = (step: number) => account.proveTwoFactor({ code: codeOf(step), at: AT, currentStep: STEP, codeAt });

    expect(proved(STEP + 1).isSuccess()).toBe(true);
    expect(proved(STEP + 1).isFailure() && proved(STEP + 1).error).toBeInstanceOf(TwoFactorRequired);
    expect(proved(STEP).isFailure()).toBe(true);
  });

  it('refuses the code the confirmation used, at sign-in too', () => {
    const account = enabled();
    const result = account.proveTwoFactor({ code: codeOf(STEP), at: AT, currentStep: STEP, codeAt });
    expect(result.isFailure()).toBe(true);
  });

  it('refuses a code outside the steps around now', () => {
    const account = enabled();
    expect(account.proveTwoFactor({ code: codeOf(STEP + 2), at: AT, currentStep: STEP, codeAt }).isFailure()).toBe(
      true,
    );
  });
});

describe('Account: recovery codes', () => {
  it('work once, in place of a code', () => {
    const account = enabled();
    const once = account.proveTwoFactor({ recoveryCode: RECOVERY_CODES[3], at: AT, currentStep: STEP, codeAt });
    expect(once.isSuccess()).toBe(true);

    const again = account.proveTwoFactor({ recoveryCode: RECOVERY_CODES[3], at: AT, currentStep: STEP, codeAt });
    expect(again.isFailure() && again.error).toBeInstanceOf(TwoFactorRequired);
    expect(account.toSnapshot().twoFactor?.recoveryCodes).toHaveLength(9);
  });

  it('are kept as hashes, never as the codes themselves, and still work once reconstituted', () => {
    const snapshot = enabled().toSnapshot();
    const kept = snapshot.twoFactor?.recoveryCodes ?? [];
    expect(kept).toHaveLength(10);
    for (const code of RECOVERY_CODES) expect(kept).not.toContain(code);
    expect(kept).toContain(recoveryCodeHash(SECRET, RECOVERY_CODES[0]));

    const reconstituted = Account.fromSnapshot(snapshot);
    const proved = reconstituted.proveTwoFactor({ recoveryCode: RECOVERY_CODES[0], at: AT, currentStep: STEP, codeAt });
    expect(proved.isSuccess()).toBe(true);
  });

  it('change nothing for an account with two-factor sign-in off', () => {
    const result = signedUp().proveTwoFactor({ at: AT, currentStep: STEP, codeAt });
    expect(result.isSuccess()).toBe(true);
  });
});

describe('Account: turning it off', () => {
  it('is refused with a wrong code, and is off with a recovery code, which spends them all', () => {
    const account = enabled();
    const wrong = account.disableTwoFactor({
      passwordMatches: true,
      code: '000001',
      at: AT,
      currentStep: STEP,
      codeAt,
    });
    expect(wrong.isFailure() && wrong.error).toBeInstanceOf(WrongTwoFactorCode);

    const off = account.disableTwoFactor({
      passwordMatches: true,
      recoveryCode: RECOVERY_CODES[0],
      at: AT,
      currentStep: STEP,
      codeAt,
    });
    expect(off.isSuccess()).toBe(true);
    expect(account.twoFactorEnabled).toBe(false);
    expect(account.toSnapshot().twoFactor).toBeNull();

    const again = account.disableTwoFactor({
      passwordMatches: true,
      recoveryCode: RECOVERY_CODES[1],
      at: AT,
      currentStep: STEP,
      codeAt,
    });
    expect(again.isFailure() && again.error).toBeInstanceOf(TwoFactorNotOn);
  });

  it('is on again with a new secret: the old recovery codes are gone', () => {
    const account = enabled();
    account.disableTwoFactor({ passwordMatches: true, code: codeOf(STEP + 1), at: AT, currentStep: STEP + 1, codeAt });
    account.startTwoFactor({ secret: 'M'.repeat(32), at: AT });
    expect(account.toSnapshot().twoFactorPendingSecret).toBe('M'.repeat(32));
    expect(account.toSnapshot().twoFactor).toBeNull();
  });

  it('is cleared with the account when it closes', () => {
    const account = enabled();
    account.close({ staysToCome: false });
    expect(account.toSnapshot().twoFactor).toBeNull();
    expect(account.toSnapshot().twoFactorPendingSecret).toBeNull();
  });
});

describe('Account: the stored state', () => {
  it('is rebuilt from storage, and refuses a pending secret next to one that is on', () => {
    const snapshot = enabled().toSnapshot();
    expect(Account.fromSnapshot(snapshot).twoFactorEnabled).toBe(true);
    expect(() => Account.fromSnapshot({ ...snapshot, twoFactorPendingSecret: SECRET })).toThrow(/pending secret/);
  });
});
