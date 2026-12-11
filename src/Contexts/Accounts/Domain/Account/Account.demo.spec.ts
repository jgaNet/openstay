import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountMarkedAsDemoEvent, AccountUnmarkedAsDemoEvent } from './AccountDemo';
import { AccountRoles } from './AccountRoles';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const typeOf = (error: unknown) => (error as { type?: string }).type;

function registered(roles: string[] = ['host']): Account {
  const account = Account.register({
    today: '2026-01-15',
    email: Email.create('host@example.com').data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(roles).data!,
  });
  account.pullDomainEvents();
  return account;
}

describe('Account marked as a demo account', () => {
  it('is no demo account until an administrator marks it, and records who did and when', () => {
    const account = registered();
    expect(account.isDemo).toBe(false);

    expect(account.markAsDemo({ by: 'admin-1', at: NOW }).isSuccess()).toBe(true);
    expect(account.isDemo).toBe(true);
    expect(account.toSnapshot().demo).toBe(true);
    expect(account.pullDomainEvents()).toEqual([
      AccountMarkedAsDemoEvent.set({ accountId: account._id.value, by: 'admin-1', at: NOW.toISOString() }),
    ]);
  });

  it('refuses a demo account marked again, an account that is no host, and a closed one, recording nothing', () => {
    const account = registered();
    account.markAsDemo({ by: 'admin-1', at: NOW });
    account.pullDomainEvents();
    const again = account.markAsDemo({ by: 'admin-1', at: NOW });
    expect(again.isFailure() && typeOf(again.error)).toBe('AccountIsDemo');

    const traveller = registered(['traveller']);
    const notAHost = traveller.markAsDemo({ by: 'admin-1', at: NOW });
    expect(notAHost.isFailure() && typeOf(notAHost.error)).toBe('NotAHost');

    const closed = registered();
    closed.close({ staysToCome: false });
    closed.pullDomainEvents();
    const gone = closed.markAsDemo({ by: 'admin-1', at: NOW });
    expect(gone.isFailure() && typeOf(gone.error)).toBe('AccountIsClosed');
    expect([...account.pullDomainEvents(), ...traveller.pullDomainEvents(), ...closed.pullDomainEvents()]).toEqual([]);
  });

  it('has its mark removed, and refuses an account with no mark', () => {
    const account = registered();
    const none = account.unmarkAsDemo({ by: 'admin-1', at: NOW });
    expect(none.isFailure() && typeOf(none.error)).toBe('AccountNotDemo');

    account.markAsDemo({ by: 'admin-1', at: NOW });
    account.pullDomainEvents();
    expect(account.unmarkAsDemo({ by: 'admin-1', at: NOW }).isSuccess()).toBe(true);
    expect(account.isDemo).toBe(false);
    expect(account.pullDomainEvents()).toEqual([
      AccountUnmarkedAsDemoEvent.set({ accountId: account._id.value, by: 'admin-1', at: NOW.toISOString() }),
    ]);
  });

  it('keeps the mark through a snapshot, rebuilt without recording it, and refuses a snapshot with no word on it', () => {
    const account = registered();
    account.markAsDemo({ by: 'admin-1', at: NOW });
    const again = Account.fromSnapshot(account.toSnapshot());
    expect(again.isDemo).toBe(true);
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() => Account.fromSnapshot({ ...account.toSnapshot(), demo: undefined as unknown as boolean })).toThrow();
  });
});
