import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountLanguage } from './AccountLanguage';
import { AccountRoles } from './AccountRoles';
import { resetTokenHash } from './PasswordReset';
import { AccountInvitedEvent, TemporaryPasswordReplacedEvent } from './TemporaryPassword';

const at = new Date('2026-12-26T10:00:00.000Z');
const days = (n: number) => new Date(at.getTime() + n * 86_400_000);
const TEMPORARY = 'Abcd2345Efgh';
const AGAIN = 'Zyxw9876Vuts';
const typeOf = (error: unknown) => (error as { type?: string }).type;
const invitation = {
  id: 'invitation-1',
  invitedBy: 'member-1',
  invitedByName: 'Camille D.',
  tripName: 'Atlantic coast',
  invitationUrl: 'https://akoste.test/trips/join/#secret',
};

function invited(): Account {
  const made = Account.invite({
    email: Email.create('friend@example.com').data!,
    language: AccountLanguage.create('en').data!,
    temporaryPassword: TEMPORARY,
    temporaryPasswordHash: 'temporary-hash',
    invitation,
    at,
  });
  expect(made.isSuccess()).toBe(true);
  return made.data!;
}

describe('Account invited to a trip with a temporary password (ADR 237)', () => {
  it('makes a traveller in the inviter’s language, keeps the hash, and announces the password for seven days', () => {
    const account = invited();
    const snapshot = account.toSnapshot();
    expect(snapshot).toMatchObject({
      roles: ['traveller'],
      language: 'en',
      passwordHash: 'temporary-hash',
      emailVerified: false,
      temporaryPasswordUntil: days(7).toISOString(),
    });
    expect(JSON.stringify(snapshot)).not.toContain(TEMPORARY);
    const events = account.pullDomainEvents();
    expect(events.map(e => e.name)).toEqual(['AccountRegisteredEvent', AccountInvitedEvent.name]);
    expect(events[1].payload).toEqual({
      ...invitation,
      accountId: account.toSnapshot().id,
      temporaryPassword: TEMPORARY,
      expiresAt: days(7).toISOString(),
    });
    expect(account.passwordStateAt(days(6))).toBe('temporary');
    expect(account.passwordStateAt(days(7))).toBe('expired');
  });

  it('refuses a temporary password the port proposed out of its shape (MalformedTemporaryPassword)', () => {
    const made = Account.invite({
      email: Email.create('friend@example.com').data!,
      language: AccountLanguage.default(),
      temporaryPassword: 'short',
      temporaryPasswordHash: 'hash',
      invitation,
      at,
    });
    expect(typeOf(made.error)).toBe('MalformedTemporaryPassword');
  });

  it('gives an account still waiting a new password when invited again, the old one replaced; one with its own, none', () => {
    const waiting = invited();
    waiting.pullDomainEvents();
    expect(
      waiting
        .inviteAgain({ temporaryPassword: AGAIN, temporaryPasswordHash: 'again-hash', invitation, at: days(8) })
        .isSuccess(),
    ).toBe(true);
    expect(waiting.passwordHash).toBe('again-hash');
    expect(waiting.passwordStateAt(days(9))).toBe('temporary');
    expect(waiting.pullDomainEvents()[0].payload).toMatchObject({
      temporaryPassword: AGAIN,
      expiresAt: days(15).toISOString(),
    });

    const own = Account.register({
      email: Email.create('own@example.com').data!,
      passwordHash: 'own-hash',
      roles: AccountRoles.create(['traveller']).data!,
    });
    own.pullDomainEvents();
    expect(
      own.inviteAgain({ temporaryPassword: AGAIN, temporaryPasswordHash: 'again-hash', invitation, at }).isSuccess(),
    ).toBe(true);
    expect(own.passwordHash).toBe('own-hash');
    expect(own.passwordStateAt(at)).toBe('own');
    expect(own.pullDomainEvents()[0].payload).toMatchObject({ temporaryPassword: null, expiresAt: null });
  });

  it('replaces the temporary password with the person’s own, verifies the email and ends the sessions; expired, TemporaryPasswordExpired', () => {
    const account = invited();
    account.pullDomainEvents();
    const epoch = account.toSnapshot().sessionEpoch;
    expect(account.replaceTemporaryPassword({ passwordHash: 'own-hash', at: days(1) }).isSuccess()).toBe(true);
    expect(account.toSnapshot()).toMatchObject({
      passwordHash: 'own-hash',
      temporaryPasswordUntil: null,
      emailVerified: true,
      sessionEpoch: epoch + 1,
    });
    expect(account.pullDomainEvents().map(e => e.name)).toEqual(
      expect.arrayContaining([TemporaryPasswordReplacedEvent.name, 'EmailVerifiedEvent']),
    );
    expect(account.passwordStateAt(days(30))).toBe('own');

    const late = invited();
    expect(typeOf(late.replaceTemporaryPassword({ passwordHash: 'own-hash', at: days(7) }).error)).toBe(
      'TemporaryPasswordExpired',
    );
  });

  it('lets a reset set the account’s own password in place of a temporary one, and is kept through a snapshot', () => {
    const account = invited();
    const token = 'A'.repeat(42) + 'b';
    account.requestPasswordReset({ token, at: days(8), validForSeconds: 1800 });
    expect(account.toSnapshot().passwordReset?.tokenHash).toBe(resetTokenHash(token));
    expect(Account.fromSnapshot(account.toSnapshot()).passwordStateAt(days(8))).toBe('expired');
    expect(account.resetPassword({ token, passwordHash: 'own-hash', at: days(8) }).isSuccess()).toBe(true);
    expect(Account.fromSnapshot(account.toSnapshot()).passwordStateAt(days(8))).toBe('own');
  });
});
