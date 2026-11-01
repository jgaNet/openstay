import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { IResult } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { SqliteAccountRepository } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountRepository';
import { SqliteAccountQueries } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountQueries';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';
import { accountsSchema } from '@Contexts/Accounts/Infrastructure/Sqlite/accountsSchema';
import { accountTokenSecret } from '@Contexts/Accounts/Infrastructure/Crypto/accountTokenSecret';

const ok = <T>(result: IResult<T>): T => {
  if (result.isFailure()) throw new Error(`Expected a success, got ${result.error.type}`);
  return result.data;
};

const newAccount = (email: string) =>
  Account.create({
    email: ok(Email.create(email)),
    passwordHash: 'scrypt$salt$key',
    roles: ok(AccountRoles.create(['traveller'])),
  });

describe('SqliteAccountRepository', () => {
  let dir: string;
  let path: string;
  let db: SqliteDatabase;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-accounts-'));
    path = join(dir, 'openstay.sqlite');
    db = new SqliteDatabase(() => path, [accountsSchema]);
    db.open();
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('stores an account and finds it by id and by its email, whatever the case', async () => {
    const repository = new SqliteAccountRepository(db);
    const account = newAccount('Ana@Example.com');

    expect(await repository.save(account)).toMatchObject({ error: undefined });

    const byId = await repository.findById(account.id);
    expect(byId?.toSnapshot()).toEqual({ ...account.toSnapshot(), version: 1 });
    expect((await repository.findByEmail(ok(Email.create('ANA@example.com'))))?.id.value).toBe(account.id.value);
  });

  it('refuses a second account with an email already used, whatever its case', async () => {
    const repository = new SqliteAccountRepository(db);
    await repository.save(newAccount('ana@example.com'));

    const second = await repository.save(newAccount('Ana@Example.com'));

    expect(second.isFailure() && second.error.type).toBe('EmailAlreadyUsed');
  });

  it('refuses to save an account over a version newer than the one it was read at', async () => {
    const repository = new SqliteAccountRepository(db);
    const account = newAccount('bo@example.com');
    await repository.save(account);

    const first = (await repository.findById(account.id))!;
    const second = (await repository.findById(account.id))!;
    expect(await repository.save(first)).toMatchObject({ error: undefined });

    const stale = await repository.save(second);
    expect(stale.isFailure() && stale.error.type).toBe('ConcurrencyConflict');
  });

  it('keeps what it stored when the database is closed and opened again, and the token key with it', async () => {
    const repository = new SqliteAccountRepository(db);
    const account = newAccount('cy@example.com');
    await repository.save(account);
    const secret = accountTokenSecret(db);
    db.close();

    const reopened = new SqliteDatabase(() => path, [accountsSchema]);
    reopened.open();
    try {
      const found = await new SqliteAccountRepository(reopened).findByEmail(ok(Email.create('cy@example.com')));
      expect(found?.id.value).toBe(account.id.value);
      expect(await new SqliteAccountQueries(reopened).findView(account.id.value)).toEqual({
        id: account.id.value,
        email: 'cy@example.com',
        roles: ['traveller'],
      });
      expect(accountTokenSecret(reopened)).toBe(secret);
    } finally {
      reopened.close();
    }
    db = new SqliteDatabase(() => path, [accountsSchema]);
  });
});
