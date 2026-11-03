import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRole, AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { Password } from '@Contexts/Accounts/Domain/Account/Password';
import { AccountRegisteredEvent } from '@Contexts/Accounts/Domain/Account/Events/AccountEvents';

const ok = <T>(result: IResult<T>): T => {
  if (result.isFailure()) throw new Error(`Expected a success, got ${result.error.type}`);
  return result.data;
};

const refusedWith = <T>(result: IResult<T>): string => {
  if (result.isSuccess()) throw new Error('Expected a refusal');
  return result.error.type;
};

describe('Account', () => {
  it('registers a traveller and records the registration with the account it made', () => {
    const account = Account.create({
      email: ok(Email.create('Ana@Example.com')),
      passwordHash: 'hash',
      roles: ok(AccountRoles.create(['traveller'])),
    });

    expect(account.version).toBe(0);
    expect(account.roles.has(AccountRole.TRAVELLER)).toBe(true);
    expect(account.roles.has(AccountRole.HOST)).toBe(false);
    expect(account.pullDomainEvents()).toEqual([
      AccountRegisteredEvent.set({ accountId: account.id.value, email: 'ana@example.com', roles: ['traveller'] }),
    ]);
  });

  it('keeps its snapshot, the version included, and rebuilds from it without recording anything', () => {
    const account = Account.create({
      email: ok(Email.create('bo@example.com')),
      passwordHash: 'hash',
      roles: ok(AccountRoles.create(['host', 'traveller'])),
    });
    const snapshot = { ...account.toSnapshot(), version: 3 };

    const rebuilt = Account.fromSnapshot(snapshot);

    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('closes once: its email and password are forgotten, and the closing is recorded', () => {
    const account = Account.create({
      email: Email.create('leaves@example.test').data as Email,
      passwordHash: 'hash',
      roles: AccountRoles.create(['traveller']).data as AccountRoles,
    });
    account.pullDomainEvents();

    const at = new Date('2030-01-02T03:04:05.000Z');
    expect(account.close(at).isFailure()).toBe(false);

    expect(account.closed).toBe(true);
    expect(account.email).toBeUndefined();
    expect(account.passwordHash).toBeUndefined();
    expect(account.toSnapshot()).toEqual(
      expect.objectContaining({ email: null, passwordHash: null, closedAt: at.toISOString() }),
    );
    expect(account.pullDomainEvents()).toEqual([expect.objectContaining({ payload: { accountId: account.id.value } })]);
    expect(account.close().isFailure()).toBe(true);
    expect(account.pullDomainEvents()).toEqual([]);
  });

  it('throws on corrupted storage: that is a programming error, not a refusal', () => {
    expect(() =>
      Account.fromSnapshot({
        id: 'x',
        email: 'not-an-email',
        passwordHash: 'h',
        roles: ['traveller'],
        closedAt: null,
        version: 1,
      }),
    ).toThrow('corrupted');
  });
});

describe('AccountRoles', () => {
  it('keeps one or both roles, in their declared order, and no duplicate', () => {
    expect(ok(AccountRoles.create(['host', 'traveller', 'host'])).value).toEqual([
      AccountRole.TRAVELLER,
      AccountRole.HOST,
    ]);
    expect(ok(AccountRoles.create(['host'])).value).toEqual([AccountRole.HOST]);
  });

  it('refuses no role, and any other word', () => {
    expect(refusedWith(AccountRoles.create([]))).toBe('NoRoleGiven');
    expect(refusedWith(AccountRoles.create(['traveler']))).toBe('UnknownRole');
  });

  it('is equal to another set of the same roles', () => {
    expect(ok(AccountRoles.create(['host', 'traveller'])).equals(ok(AccountRoles.create(['traveller', 'host'])))).toBe(
      true,
    );
  });
});

describe('Password', () => {
  it('accepts eight characters or more, and refuses fewer', () => {
    expect(ok(Password.create('12345678')).value).toBe('12345678');
    expect(refusedWith(Password.create('1234567'))).toBe('PasswordTooShort');
  });
});
