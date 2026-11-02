import { Module } from '@Architecture/Application';

import { applicationDatabase } from '@Bootstrap/Fastify/database';

import { accountRoles } from '@Contexts/Accounts/module.local';
import {
  ApplyProviderEventEventCommandEvent,
  ApplyProviderEventCommandHandler,
  OpenPayoutAccountCommandEvent,
  OpenPayoutAccountCommandHandler,
} from '@Contexts/Payments/Application/Commands';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries';
import { AccountsHosts } from '@Contexts/Payments/Infrastructure/Accounts/AccountsHosts';
import { HttpPaymentProvider } from '@Contexts/Payments/Infrastructure/Http/HttpPaymentProvider';
import { SqlitePayoutAccountQueries } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePayoutAccountQueries';
import { SqlitePayoutAccountRepository } from '@Contexts/Payments/Infrastructure/Sqlite/SqlitePayoutAccountRepository';

/** Payout accounts are written once, in the application's database. */
const payoutAccounts = new SqlitePayoutAccountRepository(applicationDatabase);
const payoutAccountQueries = new SqlitePayoutAccountQueries(applicationDatabase);

/** Who is a host is Accounts' fact, asked through Payments' own Hosts port. */
const hosts = new AccountsHosts(accountRoles);

/** The one payment provider, at PAYMENT_PROVIDER_URL; read when it is asked, so a server without one starts. */
const provider = new HttpPaymentProvider();

/**
 * The Payments context, declared by the J4 session (conventions/domain.yaml, ADR 27). It believes the provider, and
 * only the provider: so far, the payout account a host opens, and the status the provider's webhook gives it.
 */
export const localPaymentsModule = new Module({
  name: 'Payments',
  commands: [
    {
      event: OpenPayoutAccountCommandEvent,
      handlers: [new OpenPayoutAccountCommandHandler(payoutAccounts, hosts, provider)],
    },
    {
      event: ApplyProviderEventEventCommandEvent,
      handlers: [new ApplyProviderEventCommandHandler(payoutAccounts)],
    },
  ],
  queries: [new GetPayoutAccountQueryHandler(payoutAccountQueries, hosts)],
});
