import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { ApplyProviderEventEventCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { ApplyProviderEventEventCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandHandler';
import { OpenPayoutAccountCommandEvent } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandEvent';
import { OpenPayoutAccountCommandHandler } from '@Contexts/Payments/Application/Commands/OpenPayoutAccount/OpenPayoutAccountCommandHandler';
import { GetPayoutAccountQueryHandler } from '@Contexts/Payments/Application/Queries/GetPayoutAccount/GetPayoutAccountQueryHandler';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IWebhookSignatures } from '@Contexts/Payments/Application/Ports/IWebhookSignatures';
import { HmacWebhookSignatures } from '@Contexts/Payments/Infrastructure/HmacWebhookSignatures';
import { SqliteProviderEvents } from '@Contexts/Payments/Infrastructure/SqliteProviderEvents';
import { SqlitePayoutAccountQueries } from '@Contexts/Payments/Infrastructure/SqlitePayoutAccountQueries';
import { SqlitePayoutAccounts } from '@Contexts/Payments/Infrastructure/SqlitePayoutAccounts';

/**
 * The Payments context, wired to the database and to the payment provider (docs/adr/0031). `hosts` answers whether an account
 * is a host: the composition root gives the adapter over Accounts' read model. `provider` is the one provider OpenStay works
 * with, or a refusal when the server has none. `webhookSecret` is what the provider's signatures are checked with; without one,
 * no webhook is accepted. It returns the module, and the webhook check the routes of the webhook use.
 */
export function paymentsWiring(
  database: SqliteDatabase,
  hosts: IHosts,
  provider: IPaymentProvider,
  webhookSecret: string | undefined,
): { module: Module; webhookSignatures: IWebhookSignatures } {
  const accounts = new SqlitePayoutAccounts(database);
  const accountQueries = new SqlitePayoutAccountQueries(database);
  const providerEvents = new SqliteProviderEvents(database);

  const module = new Module({
    name: 'Payments',
    commands: [
      {
        event: OpenPayoutAccountCommandEvent,
        handlers: [new OpenPayoutAccountCommandHandler(accounts, hosts, provider)],
      },
      {
        event: ApplyProviderEventEventCommandEvent,
        handlers: [new ApplyProviderEventEventCommandHandler(accounts, providerEvents)],
      },
    ],
    queries: [new GetPayoutAccountQueryHandler(accountQueries, hosts)],
  });

  return { module, webhookSignatures: new HmacWebhookSignatures(webhookSecret) };
}
