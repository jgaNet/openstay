import { Email } from '@SharedKernel/Domain';

import { Account } from './Account';
import { AccountMarkedAsTesterEvent, AccountUnmarkedAsTesterEvent } from './AccountTester';
import { AccountRoles } from './AccountRoles';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const typeOf = (error: unknown) => (error as { type?: string }).type;

function registered(roles: string[] = ['host']): Account {
  const account = Account.register({
    email: Email.create('host@example.com').data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(roles).data!,
  });
  account.pullDomainEvents();
  return account;
}

describe('Account marked as a test account (ADR 212)', () => {
  it('is no test account until an administrator marks it, and records who did and when', () => {
    const account = registered();
    expect(account.isTester).toBe(false);

    expect(account.markAsTester({ by: 'admin-1', at: NOW }).isSuccess()).toBe(true);
    expect(account.isTester).toBe(true);
    expect(account.toSnapshot().tester).toBe(true);
    expect(account.pullDomainEvents()).toEqual([
      AccountMarkedAsTesterEvent.set({ accountId: account._id.value, by: 'admin-1', at: NOW.toISOString() }),
    ]);
  });

  it('marks a traveller as well as a host, and refuses a test account marked again and a closed one, recording nothing', () => {
    const account = registered();
    account.markAsTester({ by: 'admin-1', at: NOW });
    account.pullDomainEvents();
    const again = account.markAsTester({ by: 'admin-1', at: NOW });
    expect(again.isFailure() && typeOf(again.error)).toBe('AccountIsTester');

    const traveller = registered(['traveller']);
    expect(traveller.markAsTester({ by: 'admin-1', at: NOW }).isSuccess()).toBe(true);
    traveller.pullDomainEvents();

    const closed = registered();
    closed.close({ staysToCome: false });
    closed.pullDomainEvents();
    const gone = closed.markAsTester({ by: 'admin-1', at: NOW });
    expect(gone.isFailure() && typeOf(gone.error)).toBe('AccountIsClosed');
    expect([...account.pullDomainEvents(), ...traveller.pullDomainEvents(), ...closed.pullDomainEvents()]).toEqual([]);
  });

  it('has its mark removed, and refuses an account with no mark', () => {
    const account = registered();
    const none = account.unmarkAsTester({ by: 'admin-1', at: NOW });
    expect(none.isFailure() && typeOf(none.error)).toBe('AccountNotTester');

    account.markAsTester({ by: 'admin-1', at: NOW });
    account.pullDomainEvents();
    expect(account.unmarkAsTester({ by: 'admin-1', at: NOW }).isSuccess()).toBe(true);
    expect(account.isTester).toBe(false);
    expect(account.pullDomainEvents()).toEqual([
      AccountUnmarkedAsTesterEvent.set({ accountId: account._id.value, by: 'admin-1', at: NOW.toISOString() }),
    ]);
  });

  it('keeps the mark through a snapshot, rebuilt without recording it, and refuses a snapshot with no word on it', () => {
    const account = registered();
    account.markAsTester({ by: 'admin-1', at: NOW });
    const again = Account.fromSnapshot(account.toSnapshot());
    expect(again.isTester).toBe(true);
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() => Account.fromSnapshot({ ...account.toSnapshot(), tester: undefined as unknown as boolean })).toThrow();
  });
});
