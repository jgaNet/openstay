import { randomBytes } from 'node:crypto';

import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { SignUpCommandHandler } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { SignInQueryHandler } from '@Contexts/Accounts/Application/Queries/SignIn/SignInQueryHandler';
import { SqliteAccountQueries } from '@Contexts/Accounts/Infrastructure/SqliteAccountQueries';
import { SqliteAccounts } from '@Contexts/Accounts/Infrastructure/SqliteAccounts';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';
import { HmacTokens } from '@Contexts/Accounts/Infrastructure/HmacTokens';
import { bearerAuthenticator } from '@Contexts/Accounts/Presentation/API/REST/authenticate';

/**
 * The Accounts context, wired to the database the application keeps its state in. The signing key
 * is made on the first start and kept there, so the tokens issued before a restart still hold.
 * `authenticate` is what the transport calls to say who is signed in.
 */
export function accountsWiring(database: SqliteDatabase) {
  const accounts = new SqliteAccounts(database);
  const accountQueries = new SqliteAccountQueries(database);
  const hasher = new ScryptPasswordHasher();
  const tokens = new HmacTokens(database.setting('accounts.token-key', () => randomBytes(32).toString('hex')));

  const module = new Module({
    name: 'Accounts',
    commands: [{ event: SignUpCommandEvent, handlers: [new SignUpCommandHandler(accounts, hasher)] }],
    queries: [new GetMyAccountQueryHandler(accountQueries), new SignInQueryHandler(accountQueries, hasher, tokens)],
  });

  return { module, authenticate: bearerAuthenticator(tokens), accountQueries };
}
