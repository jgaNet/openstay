import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountRoles } from './AccountRoles';
import {
  InvalidPasswordResetLink,
  MalformedPasswordResetToken,
  PasswordResetEvent,
  PasswordResetLinkExpired,
  PasswordResetRequestedEvent,
  resetTokenHash,
  sameToken,
} from './PasswordReset';

const at = new Date('2026-12-08T10:00:00.000Z');
const TTL = 1800;
const TOKEN = 'A'.repeat(42) + 'b';
const OTHER = 'C'.repeat(42) + 'd';
const later = (seconds: number) => new Date(at.getTime() + seconds * 1000);
const typeOf = (error: unknown) => (error as { type?: string }).type;

function registered(): Account {
  const account = Account.register({
    email: Email.create('forgot@example.com').data!,
    passwordHash: 'old-hash',
    roles: AccountRoles.create(['traveller']).data!,
  });
  account.pullDomainEvents();
  return account;
}

describe('Account password reset (ADR 128)', () => {
  it('keeps the link asked for until its half hour is over, as the hash of its token, and records the request with the token', () => {
    const account = registered();
    const id = account.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL });
    expect(id.isSuccess()).toBe(true);
    const expiresAt = later(TTL).toISOString();
    expect(account.toSnapshot().passwordReset).toEqual({
      id: id.data,
      tokenHash: resetTokenHash(TOKEN),
      requestedAt: at.toISOString(),
      expiresAt,
    });
    expect(account.pullDomainEvents()).toEqual([
      PasswordResetRequestedEvent.set({ id: id.data!, accountId: account._id.value, token: TOKEN, expiresAt }),
    ]);
    // The token itself is kept nowhere (ADR 155): only the event that sends it carries it.
    expect(JSON.stringify(account.toSnapshot())).not.toContain(TOKEN);
    // Rebuilt from its snapshot, it keeps it.
    expect(Account.fromSnapshot(account.toSnapshot()).toSnapshot().passwordReset).toEqual(
      account.toSnapshot().passwordReset,
    );
  });

  it('sends one link a minute: a request sooner changes nothing, a later one replaces the link before', () => {
    const account = registered();
    account.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL });
    account.pullDomainEvents();
    expect(account.requestPasswordReset({ token: OTHER, at: later(59), validForSeconds: TTL }).data).toBeNull();
    expect(account.pullDomainEvents()).toEqual([]);
    expect(account.toSnapshot().passwordReset?.tokenHash).toBe(resetTokenHash(TOKEN));

    expect(account.requestPasswordReset({ token: OTHER, at: later(60), validForSeconds: TTL }).data).toEqual(
      expect.any(String),
    );
    expect(typeOf(account.resetPassword({ token: TOKEN, passwordHash: 'new', at: later(61) }).error)).toBe(
      'InvalidPasswordResetLink',
    );
  });

  it('sets the new password through the right link once, and moves the session epoch on', () => {
    const account = registered();
    account.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL });
    account.pullDomainEvents();
    const epoch = account.sessionEpoch;

    expect(account.resetPassword({ token: OTHER, passwordHash: 'new-hash', at: later(10) }).error).toBeInstanceOf(
      InvalidPasswordResetLink,
    );
    expect(account.passwordHash).toBe('old-hash');

    expect(account.resetPassword({ token: TOKEN, passwordHash: 'new-hash', at: later(10) }).isSuccess()).toBe(true);
    expect(account.passwordHash).toBe('new-hash');
    expect(account.sessionEpoch).toBe(epoch + 1);
    expect(account.toSnapshot().passwordReset).toBeNull();
    expect(account.pullDomainEvents()).toEqual([
      PasswordResetEvent.set({ id: expect.any(String), accountId: account._id.value, at: later(10).toISOString() }),
    ]);
    expect(account.resetPassword({ token: TOKEN, passwordHash: 'again', at: later(20) }).error).toBeInstanceOf(
      InvalidPasswordResetLink,
    );
  });

  it('refuses a link past its time, one never asked for, and a malformed token from the port', () => {
    const account = registered();
    expect(account.resetPassword({ token: TOKEN, passwordHash: 'h', at }).error).toBeInstanceOf(
      InvalidPasswordResetLink,
    );
    expect(account.requestPasswordReset({ token: 'short', at, validForSeconds: TTL }).error).toBeInstanceOf(
      MalformedPasswordResetToken,
    );
    account.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL });
    expect(account.resetPassword({ token: TOKEN, passwordHash: 'h', at: later(TTL) }).error).toBeInstanceOf(
      PasswordResetLinkExpired,
    );
    expect(account.passwordHash).toBe('old-hash');
  });

  it('forgets the link when the email changes or the account closes, and refuses a closed or suspended account', () => {
    const changed = registered();
    changed.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL });
    changed.changeEmail({
      email: Email.create('new@example.com').data!,
      passwordMatches: true,
      at,
      currentStep: 0,
      codeAt: () => '',
    });
    expect(changed.toSnapshot().passwordReset).toBeNull();

    const closed = registered();
    closed.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL });
    closed.close({ staysToCome: false });
    expect(closed.toSnapshot().passwordReset).toBeNull();
    expect(typeOf(closed.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL }).error)).toBe(
      'AccountIsClosed',
    );

    const suspended = registered();
    suspended.suspend({ by: 'admin-1', reason: 'A reason to suspend', at });
    expect(typeOf(suspended.requestPasswordReset({ token: TOKEN, at, validForSeconds: TTL }).error)).toBe(
      'AccountIsSuspended',
    );
  });

  it('compares tokens whole, and throws on a stored link that is not one', () => {
    expect(sameToken(TOKEN, TOKEN)).toBe(true);
    expect(sameToken(OTHER, TOKEN)).toBe(false);
    expect(sameToken(TOKEN.slice(1), TOKEN)).toBe(false);
    const snapshot = registered().toSnapshot();
    expect(() =>
      Account.fromSnapshot({
        ...snapshot,
        passwordReset: { id: 'r', tokenHash: 'bad', requestedAt: at.toISOString(), expiresAt: at.toISOString() },
      }),
    ).toThrow('invalid password reset');
  });
});
