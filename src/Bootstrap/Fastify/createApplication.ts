import { Logger, relayOutbox } from '@Architecture/Application';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';
import { SqliteOutbox } from '@Architecture/Infrastructure/SQLite/SqliteOutbox';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/SQLite/SqliteUnitOfWork';

import { localTrackerModule, trackedEventBus } from '@Contexts/Tracker/module.local';
import { localAccountsModule, sessionTokens } from '@Contexts/Accounts/module.local';
import { accountRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes';
import { bearerAuthentication } from '@Contexts/Accounts/Presentation/API/REST/authenticate';
import { localListingsModule } from '@Contexts/Listings/module.local';
import { listingRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes';
import { localBookingModule } from '@Contexts/Booking/module.local';
import { calendarRoutes, searchRoutes } from '@Contexts/Booking/Presentation/API/REST/Routes';
import { localNotificationsModule } from '@Contexts/Notifications/module.local';
import { operationRoutes } from '@Contexts/Tracker/Presentation/API/REST/Routes';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The composition root an application starts from (ADR 27): `clean-ddd create` gives it as
 * `src/Bootstrap/Fastify/createApplication.ts`, in place of this repository's, which knows four
 * contexts. It knows two: the Tracker, because a command is answered `202 { operationId }` and
 * the Tracker is what a client follows that operation at, up to its outcome and its result
 * (`GET /v1/operations/:id`); and Accounts, which signs people in with a bearer token that
 * `authenticate` reads. The application's state lives in the SQLite file DATABASE_PATH names.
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
  const app = new FastifyApplication({
    logger,
    apiPrefix,
    port,
    webOrigins,
    authenticate: bearerAuthentication(sessionTokens),
    unitOfWork: () => new SqliteUnitOfWork(SqliteDatabase.shared),
  })
    .setEventBus(trackedEventBus)
    .registerModule(localTrackerModule)
    .registerModule(localAccountsModule)
    .registerModule(localListingsModule)
    .registerModule(localBookingModule)
    .registerModule(localNotificationsModule)
    .registerRoutes('/accounts', accountRoutes, { accountsModule: localAccountsModule })
    .registerRoutes('/listings', listingRoutes, { listingsModule: localListingsModule })
    .registerRoutes('/listings', searchRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/listings', calendarRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/operations', operationRoutes, { operationsModule: localTrackerModule });

  await app.startModules();
  // What a previous run made durable and did not publish goes out now (ADR 24): nothing, with
  // an in-memory outbox, and the line is where a store's outbox would be relayed. The context is
  // one a request would get, with a unit of work of its own, so that each reaction it delivers
  // runs in a transaction of its own and publishes through the outbox, as after a request.
  relayOutbox(new SqliteOutbox(SqliteDatabase.shared), app.getEventBus(), app.executionContext('startup'));
  return app;
}
