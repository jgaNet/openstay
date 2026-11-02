import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { accountRoles } from '@Contexts/Accounts/module.local';
import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyProviderEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventCommandHandler';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { OpenPayoutAccountCommandHandler } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandHandler';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { AccountsHosts } from '@Contexts/Payments/Infrastructure/AccountsHosts';
import {
  HttpPaymentProvider,
  UnconfiguredPaymentProvider,
} from '@Contexts/Payments/Infrastructure/HttpPaymentProvider';
import { SqlitePayoutAccounts } from '@Contexts/Payments/Infrastructure/SqlitePayoutAccounts';

/**
 * The Payments context (ADR 30, ADR 31): money through the payment provider, which it believes and nobody else. Today a
 * host's payout account: opened with the provider, and enabled or disabled only by the provider's word.
 *
 * The module is made by the composition root, which reads PAYMENT_PROVIDER_URL and PAYMENT_PROVIDER_KEY and gives them
 * here. Without a provider the module is the same and what needs the provider is refused.
 */
export function createPaymentsModule({
  providerUrl,
  providerKey = '',
}: {
  providerUrl?: string;
  providerKey?: string;
}): Module {
  const accounts = new SqlitePayoutAccounts(SqliteDatabase.shared);
  const hosts = new AccountsHosts(accountRoles);
  const provider =
    providerUrl === undefined ? new UnconfiguredPaymentProvider() : new HttpPaymentProvider(providerUrl, providerKey);

  return new Module({
    name: 'Payments',
    commands: [
      {
        event: OpenPayoutAccountCommandEvent,
        handlers: [new OpenPayoutAccountCommandHandler(accounts, hosts, provider)],
      },
      { event: ApplyProviderEventEventCommandEvent, handlers: [new ApplyProviderEventCommandHandler(accounts)] },
    ],
    queries: [new GetPayoutAccountQueryHandler(accounts)],
  });
}
