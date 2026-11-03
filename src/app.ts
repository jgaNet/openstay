import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { Accounts } from './accounts/accounts';
import { registerAccountRoutes } from './accounts/routes';
import { administratorsFromEnvironment } from './admin/administrators';
import { Reconciliations } from './admin/reconciliation';
import { registerAdminRoutes } from './admin/routes';
import { Bookings, bookingRequestTtlFromEnvironment } from './bookings/bookings';
import { paymentTtlFromEnvironment } from './bookings/lapse';
import { registerBookingRoutes } from './bookings/routes';
import { openDatabase } from './database';
import { useErrorHandler } from './http';
import { Favourites } from './favourites/favourites';
import { registerFavouriteRoutes } from './favourites/routes';
import { Holds, holdTtlFromEnvironment } from './holds/holds';
import { registerHoldRoutes } from './holds/routes';
import { Dashboard } from './hosts/dashboard';
import { HostEarnings } from './hosts/earnings';
import { HostStatement } from './hosts/statement';
import { HostTouristTax } from './hosts/tourist-tax';
import { registerHostRoutes } from './hosts/routes';
import { Listings } from './listings/listings';
import { PromotionCodes } from './listings/promotion-codes';
import { registerListingRoutes } from './listings/routes';
import { Notices, notifyUrlFromEnvironment } from './notices/notices';
import { Organisations } from './organisations/organisations';
import { registerOrganisationRoutes } from './organisations/routes';
import { BookingPayments } from './payments/booking-payments';
import { Disputes } from './payments/disputes';
import { paymentProviderFromEnvironment } from './payments/provider';
import { PayoutAccounts } from './payments/payout-accounts';
import { PayoutSchedules } from './payments/payout-schedules';
import { Payouts } from './payments/payouts';
import { Receipts } from './payments/receipts';
import { Refunds } from './payments/refunds';
import { registerPaymentRoutes } from './payments/routes';
import { WebhookEvents } from './payments/webhook-events';
import { Quotes, quoteTtlFromEnvironment } from './quotes/quotes';
import { registerQuoteRoutes } from './quotes/routes';
import { Jobs, jobsIntervalFromEnvironment } from './jobs';
import { TravellerDataExport } from './accounts/traveller-data';

/** The running application: what the server entry point and the tests start and stop. */
export interface Application {
  readonly server: FastifyInstance;
  readonly apiPrefix: string;
  /** `http://host:port` once started. */
  readonly address: string;
  /** Starts listening, and the work nobody asks for, which then runs at every interval. */
  start(port?: number): Promise<void>;
  stop(): Promise<void>;
  /** Runs the work nobody asks for once, at `at` (now by default), and resolves when it is done. */
  runJobs(at?: Date): Promise<void>;
}

/**
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What the
 * application keeps is in the PostgreSQL database at `databaseUrl` (`DATABASE_URL`, which must be set): it is prepared when it
 * is empty, and used as it is when it is not.
 * A quote is valid for `quoteTtlSeconds` (`QUOTE_TTL_SECONDS`, 1800 by default). A booking request waits for its host
 * for `bookingRequestTtlSeconds` (`BOOKING_REQUEST_TTL_SECONDS`, 86400 by default). Each new booking sends its host a
 * notice to `notifyUrl` (`NOTIFY_URL`), until the service accepts it. Without a URL nothing is sent.
 * A traveller's hold keeps its nights for `holdTtlSeconds` (`HOLD_TTL_SECONDS`, 900 by default).
 * The payment provider is at `paymentProviderUrl` (`PAYMENT_PROVIDER_URL`), with `paymentProviderKey` (`PAYMENT_PROVIDER_KEY`).
 * Without a URL there is no provider: what needs one is refused, and everything else works. Its webhooks are signed with
 * `paymentWebhookSecret` (`PAYMENT_WEBHOOK_SECRET`); without a secret every webhook is refused. A confirmed booking is paid
 * through the provider, by its traveller. A confirmed booking owes its payment within `paymentTtlSeconds` (`PAYMENT_TTL_SECONDS`,
 * 3600 by default) of its confirmation; one still unpaid past that lapses, and a payment that succeeds for it later is refunded
 * in full through the provider. A paid booking that is cancelled is refunded what its cancellation owes back, through the
 * provider too. A host, or a manager of the listing's organisation, may refund a paid booking in part, by hand, with a reason; the
 * refunds of a payment never come to more than it. Such a host may also declare a due booking paid, when it was paid outside
 * OpenStay: that payment reads `declared` and is never verified, so it does not lapse and is not paid, refunded or paid out. A host is paid what its paid bookings earned, through the provider, once its
 * payout account is enabled and a booking's check-in has begun. A host is paid each booking as it is due (`daily`, the default),
 * or everything due on a weekday of its choice, in UTC, in one payout (`weekly`); see `PUT /hosts/me/payout-schedule`. The work nobody asks for runs every `jobsIntervalSeconds`
 * (`JOBS_INTERVAL_SECONDS`, 60 by default), and asks for the refunds still owed and the payouts still due.
 * A traveller may export everything held about them, for themselves alone, at `GET /accounts/me/export`.
 * The administrators are the accounts whose emails are in `ADMIN_EMAILS`, a comma-separated list. Only they may reconcile a day's
 * movements of money against the provider's transactions of that day.
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databaseUrl = process.env.DATABASE_URL,
  quoteTtlSeconds = quoteTtlFromEnvironment(process.env.QUOTE_TTL_SECONDS),
  bookingRequestTtlSeconds = bookingRequestTtlFromEnvironment(process.env.BOOKING_REQUEST_TTL_SECONDS),
  paymentTtlSeconds = paymentTtlFromEnvironment(process.env.PAYMENT_TTL_SECONDS),
  jobsIntervalSeconds = jobsIntervalFromEnvironment(process.env.JOBS_INTERVAL_SECONDS),
  notifyUrl = process.env.NOTIFY_URL,
  holdTtlSeconds = holdTtlFromEnvironment(process.env.HOLD_TTL_SECONDS),
  paymentProviderUrl = process.env.PAYMENT_PROVIDER_URL,
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY,
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET,
  adminEmails = process.env.ADMIN_EMAILS,
}: {
  apiPrefix?: string;
  port?: number;
  databaseUrl?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  notifyUrl?: string;
  holdTtlSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
  adminEmails?: string;
} = {}): Promise<Application> {
  const notifyService = notifyUrlFromEnvironment(notifyUrl);
  const provider = paymentProviderFromEnvironment(paymentProviderUrl, paymentProviderKey);
  const administrators = administratorsFromEnvironment(adminEmails);
  const webhookSecret =
    paymentWebhookSecret === undefined || paymentWebhookSecret === '' ? undefined : paymentWebhookSecret;
  if (databaseUrl === undefined || databaseUrl === '') {
    throw new Error('DATABASE_URL is required: the PostgreSQL database OpenStay keeps its state in');
  }
  const database = await openDatabase(databaseUrl);
  const accounts = new Accounts(database);
  const listings = new Listings(database);
  const promotionCodes = new PromotionCodes(database, listings);
  const quotes = new Quotes(database, listings, quoteTtlSeconds);
  const notices = new Notices(database, notifyService);
  const bookings = new Bookings(database, listings, quotes, notices, bookingRequestTtlSeconds, paymentTtlSeconds);
  const favourites = new Favourites(database, listings);
  const holds = new Holds(database, listings, holdTtlSeconds);
  const dashboard = new Dashboard(database);
  const statement = new HostStatement(database);
  const touristTax = new HostTouristTax(database);
  const earnings = new HostEarnings(database);
  const organisations = new Organisations(database, listings);
  const payoutAccounts = new PayoutAccounts(database, provider);
  const bookingPayments = new BookingPayments(database, provider, bookings);
  const refunds = new Refunds(database, provider, bookings);
  const receipts = new Receipts(database);
  const payouts = new Payouts(database, provider);
  const payoutSchedules = new PayoutSchedules(database);
  const disputes = new Disputes(database);
  const webhookEvents = new WebhookEvents(database, [payoutAccounts, bookingPayments, refunds, payouts, disputes]);
  const jobs = new Jobs(database, refunds, payouts, jobsIntervalSeconds);
  const reconciliations = new Reconciliations(database, provider, administrators);
  const travellerData = new TravellerDataExport(bookings, quotes, holds, favourites, receipts);

  const server = Fastify();
  await server.register(cors);
  await server.register(
    async instance => {
      useErrorHandler(instance);
      registerAccountRoutes(instance, accounts, travellerData);
      registerListingRoutes(instance, accounts, listings, promotionCodes);
      registerQuoteRoutes(instance, accounts, quotes);
      registerBookingRoutes(instance, accounts, bookings);
      registerFavouriteRoutes(instance, accounts, favourites);
      registerHoldRoutes(instance, accounts, holds);
      registerHostRoutes(instance, accounts, bookings, dashboard, listings, statement, touristTax, earnings);
      registerOrganisationRoutes(instance, accounts, organisations);
      registerAdminRoutes(instance, accounts, reconciliations);
      await registerPaymentRoutes(
        instance,
        accounts,
        payoutAccounts,
        payouts,
        payoutSchedules,
        bookingPayments,
        refunds,
        receipts,
        webhookEvents,
        webhookSecret,
      );
    },
    { prefix: `/${apiPrefix}` },
  );

  let address = '';
  return {
    server,
    apiPrefix,
    get address() {
      return address;
    },
    async start(listenOn = port) {
      address = await server.listen({ port: listenOn, host: '127.0.0.1' });
      jobs.start();
    },
    async stop() {
      // The rounds and the senders finish first, so the database is not closed under one that is writing.
      await jobs.stop();
      await notices.stop();
      await server.close();
      await database.close();
    },
    runJobs(at) {
      return jobs.run(at);
    },
  };
}
