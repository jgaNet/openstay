import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import {
  SignInCommandEvent,
  SignInCommandHandler,
  SignUpCommandEvent,
  SignUpCommandHandler,
} from '@Contexts/Accounts/Application/Commands';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries';
import { SqliteAccountRepository } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountRepository';
import { SqliteAccountQueries } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteAccountQueries';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/Crypto/ScryptPasswordHasher';
import { HmacTokenIssuer } from '@Contexts/Accounts/Infrastructure/Crypto/HmacTokenIssuer';
import { accountTokenSecret } from '@Contexts/Accounts/Infrastructure/Crypto/accountTokenSecret';

/** Tokens are signed with TOKEN_SECRET when it is set, else with the key the database keeps. */
export const accountTokens = new HmacTokenIssuer(
  () => process.env.TOKEN_SECRET || accountTokenSecret(applicationDatabase),
);

const accounts = new SqliteAccountRepository(applicationDatabase);
const queries = new SqliteAccountQueries(applicationDatabase);
const passwords = new ScryptPasswordHasher();

/** What other contexts read of accounts' roles: the answer Listings adapts to its own Hosts port. */
export const accountRoles = queries;

/** What other contexts read of accounts' contact details: the answer Booking adapts to its own ContactDetails port. */
export const accountContacts = queries;

export const localAccountsModule = new Module({
  name: 'Accounts',
  commands: [
    { event: SignUpCommandEvent, handlers: [new SignUpCommandHandler(accounts, passwords)] },
    { event: SignInCommandEvent, handlers: [new SignInCommandHandler(accounts, passwords, accountTokens)] },
  ],
  queries: [new GetMyAccountQueryHandler(queries)],
});
