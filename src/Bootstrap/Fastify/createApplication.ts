import { Logger, relayOutbox } from '@Architecture/Application';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { localTrackerModule, trackedEventBus } from '@Contexts/Tracker/module.local';
import { authenticate, authentication, localAccountsModule } from '@Contexts/Accounts/module.local';
import { accountRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes';
import { localListingsModule } from '@Contexts/Listings/module.local';
import { listingRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes';
import { localBookingModule, sweepExpiredBookingRequests } from '@Contexts/Booking/module.local';
import {
  bookingRoutes,
  calendarRoutes,
  quoteRoutes,
  searchRoutes,
} from '@Contexts/Booking/Presentation/API/REST/Routes';
import { localNotificationsModule, notifying, sendDueNotices } from '@Contexts/Notifications/module.local';
import { operationRoutes } from '@Contexts/Tracker/Presentation/API/REST/Routes';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The composition root an application starts from (ADR 27): `clean-ddd create` gives it as
 * `src/Bootstrap/Fastify/createApplication.ts`, in place of this repository's, which knows four
 * contexts. It knows one, the Tracker, because a command is answered `202 { operationId }` and
 * the Tracker is what a client follows that operation at, up to its outcome and its result
 * (`GET /v1/tracker/operations/:id`). Nobody signs in here: every caller is anonymous until a
 * context that owns accounts gives the transport its `authenticate`.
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
  // What the application knows is kept in one SQLite file (ADR 2); each request's unit of work
  // stores its writes and its facts there in one transaction.
  const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
  const app = new FastifyApplication({
    logger,
    apiPrefix,
    port,
    webOrigins,
    authenticate,
    unitOfWork: () => new SqliteUnitOfWork(database),
  })
    .setEventBus(trackedEventBus)
    .registerModule(localTrackerModule)
    .registerModule(localAccountsModule)
    .registerModule(localListingsModule)
    .registerModule(localBookingModule)
    .registerModule(localNotificationsModule)
    .registerRoutes('/tracker/operations', operationRoutes, { operationsModule: localTrackerModule })
    // The product's API follows an operation at `/v1/operations/:id`; the same routes, both places.
    .registerRoutes('/operations', operationRoutes, { operationsModule: localTrackerModule })
    .registerRoutes('/accounts', accountRoutes, { accountsModule: localAccountsModule, authentication })
    .registerRoutes('/listings', listingRoutes, { listingsModule: localListingsModule })
    // Booking's routes are mounted at the root, each with its full path, since they live under two
    // collections: a search answers at the listings' collection (ADR 4), so does a listing's calendar
    // (storm host-calendar), and a quote is Booking's own (storm quote).
    .registerRoutes('/', searchRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', calendarRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', quoteRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', bookingRoutes, { bookingModule: localBookingModule });

  await app.startModules();
  // What a previous run made durable and did not publish goes out now (ADR 24): nothing, with
  // a fresh database, and the facts a crash kept from being published otherwise. The context is
  // one a request would get, with a unit of work of its own, so that each reaction it delivers
  // runs in a transaction of its own and publishes through the outbox, as after a request.
  const startup = app.executionContext('startup');
  relayOutbox(startup.unitOfWork!.outbox, app.getEventBus(), startup);
  // A request nobody decided in time is written down as expired by nobody (storm request-to-book):
  // every BOOKING_REQUEST_SWEEP_SECONDS, 60 when it is not set. It reads as expired before that.
  const sweepSeconds =
    Number(process.env.BOOKING_REQUEST_SWEEP_SECONDS) > 0 ? Number(process.env.BOOKING_REQUEST_SWEEP_SECONDS) : 60;
  app.every(sweepSeconds, 'booking-request-sweep', context => sweepExpiredBookingRequests(context));
  // Each new booking and request owes its host a notice, sent until the service accepts it (storm
  // notify-the-host, ADR 9): what is due is sent every quarter of a second, when NOTIFY_URL is set.
  if (notifying) app.every(0.25, 'notice-sender', context => sendDueNotices(context));
  return app;
}
