import { Logger, relayOutbox } from '@Architecture/Application';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';

import { localTrackerModule, trackedEventBus } from '@Contexts/Tracker/module.local';
import { accountTokens, localAccountsModule } from '@Contexts/Accounts/module.local';
import { accountTokenSecret } from '@Contexts/Accounts/Infrastructure/Crypto/accountTokenSecret';
import { accountRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes';
import { organisationRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes/organisation.routes';
import { authenticateBearer } from '@Contexts/Accounts/Presentation/API/REST/authenticate';
import { localListingsModule } from '@Contexts/Listings/module.local';
import { favouriteRoutes, listingRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes';
import { bookingRequestSweep, localBookingModule, unpaidBookingsSweep } from '@Contexts/Booking/module.local';
import {
  bookingRoutes,
  holdRoutes,
  hostRoutes,
  calendarRoutes,
  quoteRoutes,
  searchRoutes,
} from '@Contexts/Booking/Presentation/API/REST/Routes';
import { localNotificationsModule, noticeSender } from '@Contexts/Notifications/module.local';
import { localPaymentsModule, owedRefundsSweep, payoutsSweep } from '@Contexts/Payments/module.local';
import {
  earningsRoutes,
  paymentRoutes,
  payoutAccountRoutes,
  payoutRoutes,
  reconciliationRoutes,
  receiptRoutes,
  statementRoutes,
  touristTaxRoutes,
  webhookRoutes,
} from '@Contexts/Payments/Presentation/API/REST/Routes';
import { localPricingModule } from '@Contexts/Pricing/module.local';
import {
  extraGuestFeeRoutes,
  lastMinuteRoutes,
  nightlyPricesRoutes,
  promotionCodeRoutes,
} from '@Contexts/Pricing/Presentation/API/REST/Routes';
import { operationRoutes } from '@Contexts/Tracker/Presentation/API/REST/Routes';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { applicationDatabase, newUnitOfWork } from '@Bootstrap/Fastify/database';
import { jobsIntervalSeconds } from '@Bootstrap/Fastify/jobsInterval';

/** How often the sender looks for owed notices that are due, in milliseconds. */
const NOTICE_SENDER_POLL_MS = 100;

/**
 * The composition root an application starts from (ADR 27): `clean-ddd create` gives it as
 * `src/Bootstrap/Fastify/createApplication.ts`, in place of this repository's, which knows four
 * contexts. The Tracker is what a client follows an operation at, up to its outcome and its result
 * (`GET /v1/tracker/operations/:id`). The Accounts context answers who is calling: a bearer token it
 * issued makes the caller a signed-in person. The application's one database, opened here, is where
 * every request's unit of work writes, whichever context the request reaches.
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
  // The database is opened before any request, so that its schemas and its token key exist from the start.
  await applicationDatabase.open();
  accountTokens.useKey(process.env.TOKEN_SECRET || (await accountTokenSecret(applicationDatabase)));

  const app = new FastifyApplication({
    logger,
    apiPrefix,
    port,
    webOrigins,
    authenticate: authenticateBearer(accountTokens),
    unitOfWork: newUnitOfWork,
  })
    .setEventBus(trackedEventBus)
    .registerModule(localTrackerModule)
    .registerModule(localAccountsModule)
    .registerModule(localListingsModule)
    .registerModule(localBookingModule)
    .registerModule(localNotificationsModule)
    .registerModule(localPaymentsModule)
    .registerModule(localPricingModule)
    .registerRoutes('/tracker/operations', operationRoutes, { operationsModule: localTrackerModule })
    .registerRoutes('/', accountRoutes, { accountsModule: localAccountsModule })
    .registerRoutes('/', organisationRoutes, { accountsModule: localAccountsModule })
    .registerRoutes('/', listingRoutes, { listingsModule: localListingsModule })
    .registerRoutes('/', favouriteRoutes, { listingsModule: localListingsModule })
    .registerRoutes('/', extraGuestFeeRoutes, { pricingModule: localPricingModule })
    .registerRoutes('/', lastMinuteRoutes, { pricingModule: localPricingModule })
    .registerRoutes('/', promotionCodeRoutes, { pricingModule: localPricingModule })
    .registerRoutes('/', nightlyPricesRoutes, { pricingModule: localPricingModule })
    .registerRoutes('/', searchRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', calendarRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', quoteRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', bookingRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', holdRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', hostRoutes, { bookingModule: localBookingModule })
    .registerRoutes('/', payoutAccountRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', payoutRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', statementRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', earningsRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', receiptRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', touristTaxRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', reconciliationRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', paymentRoutes, { paymentsModule: localPaymentsModule })
    .registerRoutes('/', webhookRoutes, { paymentsModule: localPaymentsModule });

  app.fastify.addHook('onClose', async () => applicationDatabase.close());

  await app.startModules();
  // What a previous run made durable and did not publish goes out now (ADR 24): the outbox is in the
  // database, so an event stored before a stop, whichever context made it, is relayed here.
  await relayOutbox(applicationDatabase.outbox, app.getEventBus(), app.executionContext('startup'));

  // The jobs nobody asks for run on one timer, at least every JOBS_INTERVAL_SECONDS, each in transactions of its own: requests
  // nobody decided are expired (ADR 7; the sweep only writes their history, since a request already reads as expired at its
  // time), bookings nobody paid lapse, and the refunds owed are asked of the provider again until it takes them (ADR 32).
  // The timer does not keep the process alive, and stops with it.
  // One after the other, and never two rounds at once, since they write through the one connection.
  let running = false;
  const jobs = setInterval(() => {
    if (running) return;
    running = true;
    const jobContext = app.executionContext('jobs');
    const sweeps: [string, () => Promise<unknown>][] = [
      ['sweep of booking requests', () => bookingRequestSweep.run(jobContext)],
      ['sweep of unpaid bookings', () => unpaidBookingsSweep.run(jobContext)],
      ['sweep of owed refunds', () => owedRefundsSweep.run(jobContext)],
      ['sweep of payouts', () => payoutsSweep.run(jobContext)],
    ];
    (async () => {
      for (const [what, sweep] of sweeps) {
        await sweep().catch(error => logger.error(`The ${what} failed`, error));
      }
    })().finally(() => (running = false));
  }, jobsIntervalSeconds() * 1000);
  jobs.unref();
  app.fastify.addHook('onClose', async () => clearInterval(jobs));

  // Owed notices are sent on a timer until the service accepts them (ADR 10); with no NOTIFY_URL there is no sender.
  const sender = noticeSender();
  if (sender) {
    const noticeContext = app.executionContext('notice-sender');
    const sending = setInterval(() => {
      sender.run(noticeContext).catch(error => logger.error('The sender of notices failed', error));
    }, NOTICE_SENDER_POLL_MS);
    sending.unref();
    app.fastify.addHook('onClose', async () => clearInterval(sending));
  }
  return app;
}
