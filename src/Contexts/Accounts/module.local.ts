import { FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { SignUpCommandEvent, SignUpCommandHandler } from '@Contexts/Accounts/Application/Commands';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries';
import { Authentication } from '@Contexts/Accounts/Application/Authentication/Authentication';
import { SqliteAccountRepository } from '@Contexts/Accounts/Infrastructure/SqliteAccountRepository';
import { SqliteAccountQueries } from '@Contexts/Accounts/Infrastructure/SqliteAccountQueries';
import { ScryptPasswordHasher } from '@Contexts/Accounts/Infrastructure/ScryptPasswordHasher';
import { HmacTokens } from '@Contexts/Accounts/Infrastructure/HmacTokens';

// The accounts are kept in the application's SQLite file (DATABASE_PATH; in memory without one).
const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
const accounts = new SqliteAccountRepository(database);
const hasher = new ScryptPasswordHasher();

/** Accounts' read model, which another context adapts behind a port it owns (Listings' Hosts, ADR 3). */
export const accountQueries = new SqliteAccountQueries(database);

/** Signing in, and who a bearer token says is calling: not a command, not a query (the storm's hot spot). */
export const authentication = new Authentication(accounts, hasher, new HmacTokens(database));

/** The transport's `authenticate`: a request with a bearer token that proves something is signed in. */
export async function authenticate(request: FastifyRequest): Promise<void> {
  const [scheme, token] = (request.headers.authorization ?? '').split(' ');
  const caller = scheme === 'Bearer' && token ? authentication.callerOf(token) : null;
  if (caller) request.auth = caller;
}

export const localAccountsModule = new Module({
  name: 'Accounts',
  commands: [{ event: SignUpCommandEvent, handlers: [new SignUpCommandHandler(accounts, hasher)] }],
  queries: [new GetMyAccountQueryHandler(accountQueries)],
});
