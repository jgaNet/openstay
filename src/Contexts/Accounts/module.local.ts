import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { SignUpCommandHandler } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { SignInQueryHandler } from '@Contexts/Accounts/Application/Queries/SignIn/SignInQueryHandler';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';
import { SignedSessionTokens } from '@Contexts/Accounts/Infrastructure/SignedSessionTokens';
import { SqliteAccounts } from '@Contexts/Accounts/Infrastructure/SqliteAccounts';
import { IAccountContacts } from '@Contexts/Accounts/Domain/Ports/IAccountContacts';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Ports/IAccountRoles';

const database = SqliteDatabase.shared;
const accounts = new SqliteAccounts(database);
const passwordHasher = new ScryptPasswordHasher();

/** The key that signs the tokens: made once and kept in the database, so a token outlives a restart. */
export const sessionTokens = new SignedSessionTokens(database.secret('accounts.session-key'));

/** What another context reads of an account's roles: the read port Listings asks through (ADR 3). */
export const accountRoles: IAccountRoles = accounts;

/** What another context reads of an account's contact details: the email its owner signed up with (ADR 10). */
export const accountContacts: IAccountContacts = accounts;

export const localAccountsModule = new Module({
  name: 'Accounts',
  commands: [
    {
      event: SignUpCommandEvent,
      handlers: [new SignUpCommandHandler(accounts, passwordHasher)],
    },
  ],
  queries: [new GetMyAccountQueryHandler(accounts), new SignInQueryHandler(accounts, passwordHasher, sessionTokens)],
});
