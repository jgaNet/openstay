import { Module } from '@Architecture/Application';

import {
  SignInCommandEvent,
  SignInCommandHandler,
  SignUpCommandEvent,
  SignUpCommandHandler,
} from '@Contexts/Accounts/Application/Commands';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries';
import { SqliteAccountRepository } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountRepository';
import { SqliteAccountQueries } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountQueries';
import { SqliteDatabase } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteDatabase';
import { SqliteUnitOfWork } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteUnitOfWork';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/Crypto/ScryptPasswordHasher';
import { HmacTokenIssuer } from '@Contexts/Accounts/Infrastructure/Crypto/HmacTokenIssuer';

/** The accounts' database: the file DATABASE_PATH names, opened when the application starts. */
export const accountsDatabase = new SqliteDatabase(() => process.env.DATABASE_PATH || 'data/openstay.sqlite');

/** A unit of work for one request, over the accounts' database. */
export const newAccountsUnitOfWork = () => new SqliteUnitOfWork(accountsDatabase);

/** Tokens are signed with TOKEN_SECRET when it is set, else with the key the database keeps. */
export const accountTokens = new HmacTokenIssuer(() => process.env.TOKEN_SECRET || accountsDatabase.tokenSecret());

const accounts = new SqliteAccountRepository(accountsDatabase);
const passwords = new ScryptPasswordHasher();

export const localAccountsModule = new Module({
  name: 'Accounts',
  commands: [
    { event: SignUpCommandEvent, handlers: [new SignUpCommandHandler(accounts, passwords)] },
    { event: SignInCommandEvent, handlers: [new SignInCommandHandler(accounts, passwords, accountTokens)] },
  ],
  queries: [new GetMyAccountQueryHandler(new SqliteAccountQueries(accountsDatabase))],
});
