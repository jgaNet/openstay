import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountClosedEvent } from './AccountClosed';
import { AccountRegisteredEvent } from './AccountRegistered';
import { AccountRole, AccountRoles } from './AccountRoles';
import { Password } from './Password';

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
      version: 3,
    };

    const account = Account.fromSnapshot(snapshot);
    expect(account.pullDomainEvents()).toEqual([]);
    expect(account.toSnapshot()).toEqual(snapshot);
    expect(() => Account.fromSnapshot({ ...snapshot, roles: [] })).toThrow();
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
    const account = Account.fromSnapshot({ id: 'a-1', email: null, passwordHash: null, roles: ['host'], version: 2 });

    expect(account.isClosed).toBe(true);
    expect(account.close({ staysToCome: false }).isFailure()).toBe(true);
    expect(() =>
      Account.fromSnapshot({ id: 'a-1', email: null, passwordHash: 'hash', roles: ['host'], version: 2 }),
    ).toThrow('half closed');
  });
});
