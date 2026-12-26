import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountClosedEvent } from './AccountClosed';
import { AccountRegisteredEvent } from './AccountRegistered';
import { AccountWelcomedEvent, EmailNotVerifiedYet } from './AccountWelcome';
import { AccountIsClosed } from './AccountClosureExceptions';
import { AccountReinstatedEvent, AccountSuspendedEvent } from './AccountSuspension';
import { AccountRole, AccountRoles } from './AccountRoles';
import { Password } from './Password';

const NOW = new Date('2026-11-12T10:00:00.000Z');

describe('Password', () => {
  it('needs at least 8 characters', () => {
    expect(Password.create('1234567').isFailure()).toBe(true);
    expect(Password.create('12345678').isSuccess()).toBe(true);
  });
});

describe('AccountRoles', () => {
  it('is a set of traveller and host, in a fixed order, and never empty', () => {
    expect(AccountRoles.create(['host', 'traveller', 'host']).data?.value).toEqual([
      AccountRole.TRAVELLER,
      AccountRole.HOST,
    ]);
    expect(AccountRoles.create([]).isFailure()).toBe(true);
    expect(AccountRoles.create(['guest']).isFailure()).toBe(true);
    expect(AccountRoles.create('traveller').isFailure()).toBe(true);
  });
});

describe('Account', () => {
  it('registers with a new id and records the fact that it was registered', () => {
    const email = Email.create('Alice@Example.com').data!;
    const roles = AccountRoles.create(['host']).data!;

    const account = Account.register({ email, passwordHash: 'hash', roles });
    const [event] = account.pullDomainEvents();

    expect(account.version).toBe(0);
    expect(account.toSnapshot()).toMatchObject({ email: 'alice@example.com', roles: ['host'], version: 0 });
    expect(event).toBeInstanceOf(AccountRegisteredEvent);
    expect(event.payload).toEqual({ accountId: account._id.value, email: 'alice@example.com', roles: ['host'] });
  });

  it('is rebuilt from storage without recording anything, and refuses corrupted data', () => {
    const snapshot = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'alice@example.com',
      passwordHash: 'hash',
      roles: ['traveller'],
      suspended: false,
      sessionEpoch: 0,
      emailVerified: false,
      emailCode: null,
      twoFactorPendingSecret: null,
      twoFactor: null,
      trader: null,
      language: 'en',
      termsAccepted: null,
      demo: false,
      tester: false,
      passwordReset: null,
      welcomedOn: '2026-01-15',
      emailCodeTally: null,
      wrongProofs: [],
      temporaryPasswordUntil: null,
      version: 3,
    };

    const account = Account.fromSnapshot(snapshot);
    expect(account.pullDomainEvents()).toEqual([]);
    expect(account.toSnapshot()).toEqual(snapshot);
    expect(() => Account.fromSnapshot({ ...snapshot, roles: [] })).toThrow();
    expect(() => Account.fromSnapshot({ ...snapshot, welcomedOn: '2026-02-30' })).toThrow();
    expect(() => Account.fromSnapshot({ ...snapshot, temporaryPasswordUntil: 'soon' })).toThrow();
    expect(() => Account.fromSnapshot({ ...snapshot, wrongProofs: ['not a time'] })).toThrow();
    // An account made before the welcome stamp holds none.
    expect(Account.fromSnapshot({ ...snapshot, welcomedOn: undefined }).welcomedOn).toBeNull();
  });

  it('is given its welcome stamp the day its email is first verified, and an older verified account once, on the day it is given', () => {
    const roles = AccountRoles.create(['traveller']).data!;
    const at = new Date('2026-01-15T10:00:00Z');
    const registered = Account.register({ email: Email.create('a@example.com').data!, passwordHash: 'hash', roles });
    expect(registered.welcomedOn).toBeNull();
    registered.pullDomainEvents();

    // Not before the email is verified: the stamp comes with it.
    expect(registered.welcome({ today: '2026-01-15' }).error).toBeInstanceOf(EmailNotVerifiedYet);
    registered.requestEmailVerification({ code: '424242', at, validForSeconds: 2 * 86_400 });
    registered.pullDomainEvents();
    expect(registered.verifyEmail({ code: '424242', at: new Date('2026-01-16T09:00:00Z') }).isSuccess()).toBe(true);
    expect(registered.welcomedOn).toBe('2026-01-16');
    const recorded = registered.pullDomainEvents();
    expect(recorded.map(event => event.constructor.name)).toEqual(['EmailVerifiedEvent', 'AccountWelcomedEvent']);
    expect(recorded[1].payload).toEqual({ id: expect.any(String), accountId: registered._id.value, on: '2026-01-16' });

    const older = Account.fromSnapshot({ ...registered.toSnapshot(), welcomedOn: null });
    expect(older.welcome({ today: '2026-12-11' }).isSuccess()).toBe(true);
    expect(older.welcomedOn).toBe('2026-12-11');
    const [welcomed] = older.pullDomainEvents();
    expect(welcomed).toBeInstanceOf(AccountWelcomedEvent);
    expect(welcomed.payload).toMatchObject({ accountId: older._id.value, on: '2026-12-11' });
    expect(() => older.welcome({ today: 'today' })).toThrow();

    // Stamped already: it keeps its day, and nothing is recorded.
    expect(older.welcome({ today: '2026-12-12' }).isSuccess()).toBe(true);
    expect(older.welcomedOn).toBe('2026-12-11');
    expect(older.pullDomainEvents()).toEqual([]);

    // A closed account is no one's to welcome.
    const closed = Account.fromSnapshot({ ...registered.toSnapshot(), welcomedOn: null });
    closed.close({ staysToCome: false });
    expect(closed.welcome({ today: '2026-12-11' }).error).toBeInstanceOf(AccountIsClosed);
  });

  it('closes with no stay to come: its email and password go, and AccountClosed is recorded', () => {
    const account = Account.register({
      email: Email.create('alice@example.com').data!,
      passwordHash: 'hash',
      roles: AccountRoles.create(['traveller']).data!,
    });
    account.pullDomainEvents();

    expect(account.close({ staysToCome: false }).isSuccess()).toBe(true);

    expect(account.isClosed).toBe(true);
    expect(account.toSnapshot()).toMatchObject({ email: null, passwordHash: null });
    expect(account.pullDomainEvents()).toEqual([expect.any(AccountClosedEvent)]);
  });

  it('refuses to close while a stay is to come, and changes nothing', () => {
    const account = Account.register({
      email: Email.create('alice@example.com').data!,
      passwordHash: 'hash',
      roles: AccountRoles.create(['host']).data!,
    });
    account.pullDomainEvents();

    expect(account.close({ staysToCome: true }).isFailure()).toBe(true);
    expect(account.isClosed).toBe(false);
    expect(account.pullDomainEvents()).toEqual([]);
  });

  it('refuses a second closing, and rebuilds a closed account from storage', () => {
    const account = Account.fromSnapshot({
      id: 'a-1',
      email: null,
      passwordHash: null,
      roles: ['host'],
      suspended: false,
      sessionEpoch: 0,
      emailVerified: false,
      emailCode: null,
      twoFactorPendingSecret: null,
      twoFactor: null,
      trader: null,
      language: 'en',
      termsAccepted: null,
      demo: false,
      tester: false,
      version: 2,
    });

    expect(account.isClosed).toBe(true);
    expect(account.close({ staysToCome: false }).isFailure()).toBe(true);
    expect(() =>
      Account.fromSnapshot({
        id: 'a-1',
        email: null,
        passwordHash: 'hash',
        roles: ['host'],
        suspended: false,
        sessionEpoch: 0,
        emailVerified: false,
        emailCode: null,
        twoFactorPendingSecret: null,
        twoFactor: null,
        trader: null,
        language: 'en',
        termsAccepted: null,
        demo: false,
        tester: false,
        version: 2,
      }),
    ).toThrow('half closed');
  });
});

describe('Account suspension (request 66)', () => {
  const active = () =>
    Account.fromSnapshot({
      id: 'a-1',
      email: 'alice@example.com',
      passwordHash: 'hash',
      roles: ['host'],
      suspended: false,
      sessionEpoch: 0,
      emailVerified: false,
      emailCode: null,
      twoFactorPendingSecret: null,
      twoFactor: null,
      trader: null,
      language: 'en',
      termsAccepted: null,
      demo: false,
      tester: false,
      version: 1,
    });

  it('suspends an active account, moves its session epoch on, and records AccountSuspended', () => {
    const account = active();

    expect(account.suspend({ by: 'admin-1', reason: 'cheats travellers', at: NOW }).isSuccess()).toBe(true);
    expect(account.isSuspended).toBe(true);
    expect(account.sessionEpoch).toBe(1);
    expect(account.pullDomainEvents()).toEqual([expect.any(AccountSuspendedEvent)]);
  });

  it('refuses an administrator suspending their own account, a second suspension, and a reason out of range', () => {
    const account = active();

    expect(account.suspend({ by: 'a-1', reason: 'me', at: NOW }).isFailure()).toBe(true);
    expect(account.suspend({ by: 'admin-1', reason: '', at: NOW }).isFailure()).toBe(true);
    expect(account.suspend({ by: 'admin-1', reason: 'x'.repeat(501), at: NOW }).isFailure()).toBe(true);
    expect(account.isSuspended).toBe(false);
    expect(account.pullDomainEvents()).toEqual([]);

    expect(account.suspend({ by: 'admin-1', reason: 'cheats', at: NOW }).isSuccess()).toBe(true);
    expect(account.suspend({ by: 'admin-1', reason: 'again', at: NOW }).isFailure()).toBe(true);
  });

  it('reinstates a suspended account and moves its session epoch on again; refuses one not suspended', () => {
    const account = active();
    expect(account.reinstate({ by: 'admin-1', note: 'ok', at: NOW }).isFailure()).toBe(true);

    account.suspend({ by: 'admin-1', reason: 'cheats', at: NOW });
    account.pullDomainEvents();
    expect(account.reinstate({ by: 'admin-1', note: '', at: NOW }).isFailure()).toBe(true);
    expect(account.reinstate({ by: 'admin-1', note: 'appealed', at: NOW }).isSuccess()).toBe(true);

    expect(account.isSuspended).toBe(false);
    expect(account.sessionEpoch).toBe(2);
    expect(account.pullDomainEvents()).toEqual([expect.any(AccountReinstatedEvent)]);
  });

  it('records who suspended and reinstated the account, and when, from the time it is given (request 67)', () => {
    const account = active();
    const at = new Date('2026-05-01T10:00:00.000Z');

    account.suspend({ by: 'admin-1', reason: 'cheats', at });
    expect(account.pullDomainEvents()).toEqual([
      expect.objectContaining({
        payload: { accountId: 'a-1', reason: 'cheats', by: 'admin-1', at: '2026-05-01T10:00:00.000Z' },
      }),
    ]);

    account.reinstate({ by: 'admin-2', note: 'appealed', at });
    expect(account.pullDomainEvents()).toEqual([
      expect.objectContaining({
        payload: { accountId: 'a-1', note: 'appealed', by: 'admin-2', at: '2026-05-01T10:00:00.000Z' },
      }),
    ]);
  });

  it('refuses to suspend or reinstate a closed account', () => {
    const closed = Account.fromSnapshot({
      id: 'a-1',
      email: null,
      passwordHash: null,
      roles: ['host'],
      suspended: false,
      sessionEpoch: 0,
      emailVerified: false,
      emailCode: null,
      twoFactorPendingSecret: null,
      twoFactor: null,
      trader: null,
      language: 'en',
      termsAccepted: null,
      demo: false,
      tester: false,
      version: 2,
    });

    expect(closed.suspend({ by: 'admin-1', reason: 'cheats', at: NOW }).isFailure()).toBe(true);
    expect(closed.reinstate({ by: 'admin-1', note: 'ok', at: NOW }).isFailure()).toBe(true);
  });

  it('rebuilds a suspended account from storage, and refuses a suspended closed one as corrupted', () => {
    const account = Account.fromSnapshot({
      id: 'a-1',
      email: 'alice@example.com',
      passwordHash: 'hash',
      roles: ['host'],
      suspended: true,
      sessionEpoch: 1,
      emailVerified: false,
      emailCode: null,
      twoFactorPendingSecret: null,
      twoFactor: null,
      trader: null,
      language: 'en',
      termsAccepted: null,
      demo: false,
      tester: false,
      version: 2,
    });
    expect(account.toSnapshot()).toMatchObject({ suspended: true, sessionEpoch: 1 });

    expect(() =>
      Account.fromSnapshot({
        id: 'a-1',
        email: null,
        passwordHash: null,
        roles: ['host'],
        suspended: true,
        sessionEpoch: 1,
        emailVerified: false,
        emailCode: null,
        twoFactorPendingSecret: null,
        twoFactor: null,
        trader: null,
        language: 'en',
        termsAccepted: null,
        demo: false,
        tester: false,
        version: 2,
      }),
    ).toThrow('closed and suspended');
  });
});
