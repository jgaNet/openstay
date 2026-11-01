import { Logger, relayOutbox } from '@Architecture/Application';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';

import { localTrackerModule, trackedEventBus } from '@Contexts/Tracker/module.local';
import {
  accountsDatabase,
  accountTokens,
  localAccountsModule,
  newAccountsUnitOfWork,
} from '@Contexts/Accounts/module.local';
import { accountRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes';
import { authenticateBearer } from '@Contexts/Accounts/Presentation/API/REST/authenticate';
import { localListingsModule } from '@Contexts/Listings/module.local';
import { localBookingModule } from '@Contexts/Booking/module.local';
import { localNotificationsModule } from '@Contexts/Notifications/module.local';
import { operationRoutes } from '@Contexts/Tracker/Presentation/API/REST/Routes';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The composition root an application starts from (ADR 27): `clean-ddd create` gives it as
 * `src/Bootstrap/Fastify/createApplication.ts`, in place of this repository's, which knows four
 * contexts. The Tracker is what a client follows an operation at, up to its outcome and its result
 * (`GET /v1/tracker/operations/:id`). The Accounts context answers who is calling: a bearer token it
 * issued makes the caller a signed-in person, and its database, opened here, is where every
 * request's unit of work writes.
 *
 * A new context is added here, as the Tracker is: its module after the Tracker's, its routes
 * under its own prefix.
 */
export async function createApplication({
  logger = new ConsoleLogger({ debug: false }),
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  webOrigins = String(process.env.WEB_ORIGINS || '')
    .split(',')
    .filter(Boolean),
}: { logger?: Logger; apiPrefix?: string; port?: number; webOrigins?: string[] } = {}): Promise<FastifyApplication> {
  // The file is opened before any request, so that its tables and its token key exist from the start.
  accountsDatabase.open();

  const app = new FastifyApplication({
    logger,
    apiPrefix,
    port,
    webOrigins,
    authenticate: authenticateBearer(accountTokens),
    unitOfWork: newAccountsUnitOfWork,
  })
    .setEventBus(trackedEventBus)
    .registerModule(localTrackerModule)
    .registerModule(localAccountsModule)
    .registerModule(localListingsModule)
    .registerModule(localBookingModule)
    .registerModule(localNotificationsModule)
    .registerRoutes('/tracker/operations', operationRoutes, { operationsModule: localTrackerModule })
    .registerRoutes('/accounts', accountRoutes, { accountsModule: localAccountsModule });

  app.fastify.addHook('onClose', async () => accountsDatabase.close());

  await app.startModules();
  // What a previous run made durable and did not publish goes out now (ADR 24): the accounts'
  // outbox is in the database, so an event stored before a stop is relayed here.
  relayOutbox(accountsDatabase.outbox, app.getEventBus(), app.executionContext('startup'));
  return app;
}
