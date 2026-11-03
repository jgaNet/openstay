import { Logger, relayOutbox } from '@Architecture/Application';
import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
import { PostgresOutbox } from '@Architecture/Infrastructure/PostgreSQL/PostgresOutbox';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/PostgreSQL/PostgresUnitOfWork';

import { localTrackerModule, trackedEventBus } from '@Contexts/Tracker/module.local';
import { createAccountsModule, sessionTokens } from '@Contexts/Accounts/module.local';
import { accountRoutes, organisationRoutes } from '@Contexts/Accounts/Presentation/API/REST/Routes';
import { bearerAuthentication } from '@Contexts/Accounts/Presentation/API/REST/authenticate';
import { actorsOfListings, favouriteRecords, localListingsModule } from '@Contexts/Listings/module.local';
import { createPricingModule } from '@Contexts/Pricing/module.local';
import { pricingRoutes } from '@Contexts/Pricing/Presentation/API/REST/Routes';
import { favouriteRoutes, listingRoutes } from '@Contexts/Listings/Presentation/API/REST/Routes';
import {
  bookingRecordsOfTravellers,
  createBookingModule,
  staysToComeRecords,
  expireBookingRequests,
  lapseUnpaidBookings,
} from '@Contexts/Booking/module.local';
import {
  bookingRoutes,
  holdRoutes,
  calendarRoutes,
  hostRoutes,
  quoteRoutes,
  searchRoutes,
} from '@Contexts/Booking/Presentation/API/REST/Routes';
import { createNoticeSender, createNotificationsModule } from '@Contexts/Notifications/module.local';
import {
  createPaymentsModule,
  createPayoutsSweep,
  createRequestRefundsSweep,
  receiptRecords,
} from '@Contexts/Payments/module.local';
import {
  bookingPaymentRoutes,
  payoutAccountRoutes,
  payoutRoutes,
  receiptRoutes,
  reconciliationRoutes,
  statementRoutes,
  earningsRoutes,
  touristTaxRoutes,
  webhookRoutes,
} from '@Contexts/Payments/Presentation/API/REST/Routes';
import { operationRoutes } from '@Contexts/Tracker/Presentation/API/REST/Routes';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The composition root an application starts from (ADR 27): `clean-ddd create` gives it as
 * `src/Bootstrap/Fastify/createApplication.ts`, in place of this repository's, which knows four
 * contexts. It knows two: the Tracker, because a command is answered `202 { operationId }` and
 * the Tracker is what a client follows that operation at, up to its outcome and its result
 * (`GET /v1/operations/:id`); and Accounts, which signs people in with a bearer token that
 * `authenticate` reads. The application's state lives in the PostgreSQL database DATABASE_URL names (ADR 44).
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
  quoteTtlSeconds = quoteTtlFromEnv(process.env.QUOTE_TTL_SECONDS),
  requestTtlSeconds = requestTtlFromEnv(process.env.BOOKING_REQUEST_TTL_SECONDS),
  holdTtlSeconds = holdTtlFromEnv(process.env.HOLD_TTL_SECONDS),
  paymentTtlSeconds = paymentTtlFromEnv(process.env.PAYMENT_TTL_SECONDS),
  jobsIntervalSeconds = jobsIntervalFromEnv(process.env.JOBS_INTERVAL_SECONDS),
  notifyUrl = urlFromEnv('NOTIFY_URL', process.env.NOTIFY_URL),
  paymentProviderUrl = urlFromEnv('PAYMENT_PROVIDER_URL', process.env.PAYMENT_PROVIDER_URL),
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY ?? '',
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || undefined,
}: {
  logger?: Logger;
  apiPrefix?: string;
  port?: number;
  webOrigins?: string[];
  quoteTtlSeconds?: number;
  requestTtlSeconds?: number;
  holdTtlSeconds?: number;
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  notifyUrl?: string;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
} = {}): Promise<FastifyApplication> {
  // The schema is made before anything is served: a server started on an empty database is ready at once (ADR 44).
  await PostgresDatabase.shared.prepare();
  const bookingModule = createBookingModule({ quoteTtlSeconds, requestTtlSeconds, holdTtlSeconds, paymentTtlSeconds });
  // Accounts builds a traveller's export from the read ports of Booking, Listings and Payments: none of them imports Accounts' wiring back (ADR 53).
  const accountsModule = createAccountsModule({
    travellerBookings: bookingRecordsOfTravellers,
    travellerFavourites: favouriteRecords,
    travellerReceipts: receiptRecords,
    staysToCome: staysToComeRecords,
  });
  const pricingModule = createPricingModule({ actorsOfListings });
  const paymentsModule = createPaymentsModule({ providerUrl: paymentProviderUrl, providerKey: paymentProviderKey });
  const requestRefunds = createRequestRefundsSweep({
    providerUrl: paymentProviderUrl,
    providerKey: paymentProviderKey,
  });
  const payHosts = createPayoutsSweep({ providerUrl: paymentProviderUrl, providerKey: paymentProviderKey });
  const app = new FastifyApplication({
    logger,
    apiPrefix,
    port,
    webOrigins,
    authenticate: bearerAuthentication(sessionTokens),
    unitOfWork: () => new PostgresUnitOfWork(PostgresDatabase.shared),
  })
    .setEventBus(trackedEventBus)
    .registerModule(localTrackerModule)
    .registerModule(accountsModule)
    .registerModule(localListingsModule)
    .registerModule(bookingModule)
    .registerModule(createNotificationsModule({ notifyUrl }))
    .registerModule(paymentsModule)
    .registerModule(pricingModule)
    .registerRoutes('', accountRoutes, { accountsModule })
    .registerRoutes('', organisationRoutes, { accountsModule })
    .registerRoutes('', listingRoutes, { listingsModule: localListingsModule })
    .registerRoutes('', pricingRoutes, { pricingModule })
    .registerRoutes('', favouriteRoutes, { listingsModule: localListingsModule })
    .registerRoutes('', payoutAccountRoutes, { paymentsModule })
    .registerRoutes('', payoutRoutes, { paymentsModule })
    .registerRoutes('', statementRoutes, { paymentsModule })
    .registerRoutes('', earningsRoutes, { paymentsModule })
    .registerRoutes('', receiptRoutes, { paymentsModule })
    .registerRoutes('', touristTaxRoutes, { paymentsModule })
    .registerRoutes('', reconciliationRoutes, { paymentsModule })
    .registerRoutes('', webhookRoutes, { paymentsModule, webhookSecret: paymentWebhookSecret })
    .registerRoutes('', bookingPaymentRoutes, { paymentsModule })
    .registerRoutes('', searchRoutes, { bookingModule })
    .registerRoutes('', calendarRoutes, { bookingModule })
    .registerRoutes('', quoteRoutes, { bookingModule })
    .registerRoutes('', bookingRoutes, { bookingModule })
    .registerRoutes('', holdRoutes, { bookingModule })
    .registerRoutes('', hostRoutes, { bookingModule })
    .registerRoutes('/operations', operationRoutes, { operationsModule: localTrackerModule });

  await app.startModules();
  // What a previous run made durable and did not publish goes out now (ADR 24): nothing, with
  // an in-memory outbox, and the line is where a store's outbox would be relayed. The context is
  // one a request would get, with a unit of work of its own, so that each reaction it delivers
  // runs in a transaction of its own and publishes through the outbox, as after a request.
  void relayOutbox(new PostgresOutbox(PostgresDatabase.shared), app.getEventBus(), app.executionContext('startup'));

  // The work nobody asks for runs on one timer, every JOBS_INTERVAL_SECONDS (ADR 30): the requests nobody decided expire (ADR 8), the
  // confirmed bookings nobody paid lapse (ADR 34), the refunds owed are asked for again until the provider accepts them (ADR 34), and the
  // hosts are paid what their stays earned (ADR 37).
  // Each sweep runs in a context of its own, one after the other; a tick still running is not overlapped by the next. The timer is not
  // kept alive by the process, so a stopped application does not hold it open.
  const jobs: [string, () => Promise<unknown>][] = [
    ['expire-requests', () => expireBookingRequests.run(app.executionContext('expire-requests'))],
    ['lapse-unpaid-bookings', () => lapseUnpaidBookings.run(app.executionContext('lapse-unpaid-bookings'))],
    ['request-refunds', () => requestRefunds.run(app.executionContext('request-refunds'))],
    ['pay-hosts', () => payHosts.run(app.executionContext('pay-hosts'))],
  ];
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void (async () => {
      for (const [name, sweep] of jobs) {
        try {
          await sweep();
        } catch (error) {
          logger.error(`The sweep ${name} failed`, error);
        }
      }
    })().finally(() => {
      running = false;
    });
  }, jobsIntervalSeconds * 1000);
  timer.unref();

  // While a notification service is configured, the notices owed to hosts are sent, and sent again until accepted (ADR 11). A run
  // that is still waiting on the service is not overlapped by the next tick, so one notice is never sent twice at once.
  if (notifyUrl !== undefined) {
    const sender = createNoticeSender(notifyUrl);
    let sending = false;
    const send = setInterval(() => {
      if (sending) return;
      sending = true;
      sender
        .run(app.executionContext('send-notices'))
        .catch(error => {
          logger.error('The sending of the notices owed to hosts failed', error);
        })
        .finally(() => {
          sending = false;
        });
    }, NOTICE_SENDER_MS);
    send.unref();
    app.fastify.addHook('onClose', async () => clearInterval(send));
  }
  // Stopping the application stops its timers and releases its database connections.
  app.fastify.addHook('onClose', async () => {
    clearInterval(timer);
    await PostgresDatabase.shared.close();
  });
  return app;
}

/**
 * How often the notices owed are looked at for their next attempt, in milliseconds (ADR 11). A quarter second keeps a first retry
 * within a second of the failure that owed it, and a later one within five seconds of the attempt before it.
 */
const NOTICE_SENDER_MS = 250;

/**
 * The URL of an outside service, NOTIFY_URL (ADR 11) or PAYMENT_PROVIDER_URL (ADR 31). Unset or empty, no service is configured and nothing is sent.
 * A value that is not an absolute http or https URL is a deployment error, refused at start rather than given to each notice.
 */
function urlFromEnv(name: string, raw: string | undefined): string | undefined {
  if (raw === undefined || raw === '') return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:') return raw;
  } catch {
    // refused below, with the value named
  }
  throw new Error(`${name} is an absolute http or https URL: got "${raw}"`);
}

/**
 * How long a request waits for its host, in seconds (ADR 8): BOOKING_REQUEST_TTL_SECONDS, 86400 when it is not set. A value
 * that is not a whole number of seconds from 1 is a deployment error, refused at start rather than given to each request.
 */
function requestTtlFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 86400;
  const seconds = Number(raw);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error(`BOOKING_REQUEST_TTL_SECONDS is a whole number of seconds, 1 or more: got "${raw}"`);
  }
  return seconds;
}

/**
 * How long a hold runs, in seconds (ADR 24): HOLD_TTL_SECONDS, 900 when it is not set. A value that is not a whole number of
 * seconds from 1 is a deployment error, refused at start rather than given to each hold.
 */
function holdTtlFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 900;
  const seconds = Number(raw);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error(`HOLD_TTL_SECONDS is a whole number of seconds, 1 or more: got "${raw}"`);
  }
  return seconds;
}

/**
 * How long a confirmed booking has to be paid, in seconds (ADR 34): PAYMENT_TTL_SECONDS, 3600 when it is not set. A value that is not a
 * whole number of seconds from 1 is a deployment error, refused at start rather than given to each booking.
 */
function paymentTtlFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 3600;
  const seconds = Number(raw);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error(`PAYMENT_TTL_SECONDS is a whole number of seconds, 1 or more: got "${raw}"`);
  }
  return seconds;
}

/**
 * How often the work nobody asks for runs, in seconds (ADR 30): JOBS_INTERVAL_SECONDS, 60 when it is not set, so that a lapse, a payout
 * or a retry is never more than a minute late by default. A value that is not a whole number of seconds from 1 is refused at start.
 */
function jobsIntervalFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 60;
  const seconds = Number(raw);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error(`JOBS_INTERVAL_SECONDS is a whole number of seconds, 1 or more: got "${raw}"`);
  }
  return seconds;
}

/**
 * How long a quote stays valid, in seconds (ADR 6): QUOTE_TTL_SECONDS, 1800 when it is not set. A value that is not a
 * whole number of seconds from 1 is a deployment error, refused at start rather than given to each quote.
 */
function quoteTtlFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw === '') return 1800;
  const seconds = Number(raw);
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error(`QUOTE_TTL_SECONDS is a whole number of seconds, 1 or more: got "${raw}"`);
  }
  return seconds;
}
