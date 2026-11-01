import { InvalidEmailFormat } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { NoRole, PasswordTooShort, UnknownRole } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { AccountRegisteredEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';

const valid = { email: 'Ada@Example.com', passwordHash: 'hash', roles: ['traveller', 'host'] };

describe('Account', () => {
  it('registers with a lower-cased email and its roles, and records the fact', () => {
    const account = Account.register(valid);

    expect(account.isSuccess()).toBe(true);
    const created = account.data as Account;
    expect(created.email.value).toBe('ada@example.com');
    expect(created.roles.value).toEqual(['traveller', 'host']);
    const events = created.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(AccountRegisteredEvent);
    expect(events[0].payload).toEqual({
      accountId: created._id.value,
      email: 'ada@example.com',
      roles: ['traveller', 'host'],
    });
  });

  it('counts a role given twice once', () => {
    expect(Account.register({ ...valid, roles: ['host', 'host'] }).data?.roles.value).toEqual(['host']);
  });

  it.each([
    [{ email: 'nope' }, InvalidEmailFormat],
    [{ roles: [] }, NoRole],
    [{ roles: ['traveller', 'admin'] }, UnknownRole],
  ])('refuses %j', (change, exception) => {
    const account = Account.register({ ...valid, ...change });

    expect(account.isFailure()).toBe(true);
    expect(account.error).toBeInstanceOf(exception);
  });

  it('refuses a password shorter than 8 characters', () => {
    expect(Password.create('1234567').error).toBeInstanceOf(PasswordTooShort);
    expect(Password.create('12345678').isSuccess()).toBe(true);
  });

  it('round-trips through its snapshot, recording nothing', () => {
    const account = Account.register(valid).data as Account;
    const rebuilt = Account.fromSnapshot({ ...account.toSnapshot(), version: 3 });

    expect(rebuilt.toSnapshot()).toEqual({ ...account.toSnapshot(), version: 3 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('throws on a corrupted snapshot', () => {
    const account = Account.register(valid).data as Account;
    expect(() => Account.fromSnapshot({ ...account.toSnapshot(), roles: [] })).toThrow();
  });
});
