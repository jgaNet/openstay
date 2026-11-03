import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { AccountStore } from './accounts/account-store';
import { parseAdminEmails } from './accounts/administrators';
import { registerAccountRoutes } from './accounts/accounts.routes';
import { registerTravellerExportRoutes } from './accounts/traveller-export.routes';
import { BookingStore } from './bookings/booking-store';
import { registerBookingRoutes } from './bookings/bookings.routes';
import { openDatabase } from './database';
import { PaymentProvider } from './payments/payment-provider';
import { PayoutAccountStore } from './payments/payout-account-store';
import { WebhookEventStore } from './payments/webhook-events';
import { PaymentStore } from './payments/payment-store';
import { registerReconciliationRoutes } from './payments/reconciliation.routes';
import { registerPayoutAccountRoutes } from './payments/payout-accounts.routes';
import { registerPaymentWebhookRoutes } from './payments/webhook.routes';
import { payOwedHosts } from './payments/payout-job';
import { PayoutStore } from './payments/payout-store';
import { registerPayoutRoutes } from './payments/payouts.routes';
import { PayoutScheduleStore } from './payments/payout-schedule';
import { registerPayoutScheduleRoutes } from './payments/payout-schedules.routes';
import { registerEarningsRoutes } from './payments/earnings.routes';
import { ReceiptStore } from './payments/receipt-store';
import { registerReceiptRoutes } from './payments/receipts.routes';
import { StatementStore } from './payments/statement-store';
import { registerStatementRoutes } from './payments/statement.routes';
import { refundOwedPayments } from './payments/refund-job';
import { RefundStore } from './payments/refund-store';
import { JobRunner } from './jobs/job-runner';
import { FavouriteStore } from './favourites/favourite-store';
import { registerFavouriteRoutes } from './favourites/favourites.routes';
import { HoldStore } from './holds/hold-store';
import { registerHoldRoutes } from './holds/holds.routes';
import { registerHostRoutes } from './hosts/hosts.routes';
import { TouristTaxStore } from './hosts/tourist-tax-store';
import { registerTouristTaxRoutes } from './hosts/tourist-tax.routes';
import { OrganisationStore } from './organisations/organisation-store';
import { registerOrganisationRoutes } from './organisations/organisations.routes';
import { NoticeSender } from './notices/notice-sender';
import { NoticeStore } from './notices/notice-store';
import { ListingStore } from './listings/listing-store';
import { registerListingRoutes } from './listings/listings.routes';
import { QuoteStore } from './quotes/quote-store';
import { registerQuoteRoutes } from './quotes/quotes.routes';
import { PromotionCodeStore } from './promotions/promotion-code-store';
import { registerPromotionCodeRoutes } from './promotions/promotion-codes.routes';

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** The running application: what the server entry point and the tests start and stop. */
export interface Application {
  readonly server: FastifyInstance;
  readonly apiPrefix: string;
  /** `http://host:port` once started. */
  readonly address: string;
  start(port?: number): Promise<void>;
  stop(): Promise<void>;
  /** Runs the jobs now, once, and resolves when they are done. */
  runJobs(): Promise<void>;
}

/**
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What the application
 * knows is kept in the PostgreSQL database at `databaseUrl` (`DATABASE_URL`, required). A quote
 * is valid for `quoteTtlSeconds` seconds (`QUOTE_TTL_SECONDS`, or 1800). A request waits for its host for
 * `bookingRequestTtlSeconds` seconds (`BOOKING_REQUEST_TTL_SECONDS`, or 86400). Each new booking tells its host through
 * the notification service at `notifyUrl` (`NOTIFY_URL`), until the service accepts it; without one, nothing is sent.
 * A hold keeps its nights for `holdTtlSeconds` seconds (`HOLD_TTL_SECONDS`, or 900). Money goes through the payment
 * provider at `paymentProviderUrl` (`PAYMENT_PROVIDER_URL`), with the key `paymentProviderKey` (`PAYMENT_PROVIDER_KEY`,
 * required with a URL). Without a URL the application starts, and what needs the provider is refused. The provider's
 * webhooks at `/payments/webhook` are checked with `paymentWebhookSecret` (`PAYMENT_WEBHOOK_SECRET`); without one, none
 * is accepted. A confirmed booking is paid within `paymentTtlSeconds` seconds of its confirmation (`PAYMENT_TTL_SECONDS`,
 * or 3600), or it lapses. Money owed back, for a late payment of a lapsed booking or for a cancelled booking, is refunded
 * through the provider. A host is paid what their stay earned them, through the provider, once its check-in has begun:
 * see the payout job. A booking whose payment is disputed is not paid while the dispute is open, nor once it is lost, and
 * a lost dispute is taken from the host's statement, and a host's earnings by month (`GET /hosts/me/earnings?year=YYYY`) count the same money. A host is paid each booking as it falls due, or, if they chose a weekly
 * schedule (`PUT /hosts/me/payout-schedule`), everything due to them in one payout on their weekday, in UTC. Work nobody asks for (lapses, refunds and payouts) runs at once when the server starts and then every
 * `jobsIntervalSeconds` seconds (`JOBS_INTERVAL_SECONDS`, or 60); `Application.runJobs` runs it now. The administrators are
 * the accounts whose email is in `adminEmails` (`ADMIN_EMAILS`, a comma-separated list); only they reconcile a day's money
 * with the provider's transactions. An account closes itself (`POST /accounts/me/close`), unless it has a stay to come: its
 * email and password go, its listings are archived, and its bookings and their money are kept, without its contact.
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databaseUrl = process.env.DATABASE_URL,
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || 1800),
  bookingRequestTtlSeconds = Number(process.env.BOOKING_REQUEST_TTL_SECONDS || 86400),
  notifyUrl = process.env.NOTIFY_URL || undefined,
  holdTtlSeconds = Number(process.env.HOLD_TTL_SECONDS || 900),
  paymentProviderUrl = process.env.PAYMENT_PROVIDER_URL || undefined,
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY || undefined,
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || undefined,
  paymentTtlSeconds = Number(process.env.PAYMENT_TTL_SECONDS || 3600),
  jobsIntervalSeconds = Number(process.env.JOBS_INTERVAL_SECONDS || 60),
  adminEmails = process.env.ADMIN_EMAILS || '',
}: {
  apiPrefix?: string;
  port?: number;
  databaseUrl?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
  notifyUrl?: string;
  holdTtlSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  adminEmails?: string;
} = {}): Promise<Application> {
  if (databaseUrl === undefined || databaseUrl === '') {
    throw new Error('DATABASE_URL must be set to the PostgreSQL database OpenStay keeps its state in');
  }
  if (!Number.isInteger(quoteTtlSeconds) || quoteTtlSeconds < 1) {
    throw new Error(`QUOTE_TTL_SECONDS must be a whole number of seconds, at least 1 (got ${quoteTtlSeconds})`);
  }
  if (!Number.isInteger(bookingRequestTtlSeconds) || bookingRequestTtlSeconds < 1) {
    throw new Error(
      `BOOKING_REQUEST_TTL_SECONDS must be a whole number of seconds, at least 1 (got ${bookingRequestTtlSeconds})`,
    );
  }
  if (!Number.isInteger(holdTtlSeconds) || holdTtlSeconds < 1) {
    throw new Error(`HOLD_TTL_SECONDS must be a whole number of seconds, at least 1 (got ${holdTtlSeconds})`);
  }
  if (!Number.isInteger(paymentTtlSeconds) || paymentTtlSeconds < 1) {
    throw new Error(`PAYMENT_TTL_SECONDS must be a whole number of seconds, at least 1 (got ${paymentTtlSeconds})`);
  }
  if (!Number.isInteger(jobsIntervalSeconds) || jobsIntervalSeconds < 1) {
    throw new Error(`JOBS_INTERVAL_SECONDS must be a whole number of seconds, at least 1 (got ${jobsIntervalSeconds})`);
  }
  if (notifyUrl !== undefined && !isHttpUrl(notifyUrl)) {
    throw new Error(`NOTIFY_URL must be an http or https URL (got ${notifyUrl})`);
  }
  if (paymentProviderUrl !== undefined && !isHttpUrl(paymentProviderUrl)) {
    throw new Error(`PAYMENT_PROVIDER_URL must be an http or https URL (got ${paymentProviderUrl})`);
  }
  if (paymentProviderUrl !== undefined && paymentProviderKey === undefined) {
    throw new Error('PAYMENT_PROVIDER_KEY must be set when PAYMENT_PROVIDER_URL is');
  }
  const db = await openDatabase(databaseUrl);
  const accounts = new AccountStore(db);
  const listings = new ListingStore(db, paymentTtlSeconds);
  const quotes = new QuoteStore(db);
  const promotionCodes = new PromotionCodeStore(db);
  const bookings = new BookingStore(db, paymentTtlSeconds);
  const favourites = new FavouriteStore(db);
  const holds = new HoldStore(db);
  const organisations = new OrganisationStore(db);
  const notices = new NoticeSender(new NoticeStore(db), notifyUrl);
  const payouts = new PayoutAccountStore(db);
  const payments = new PaymentStore(db);
  const webhookEvents = new WebhookEventStore(db);
  const refunds = new RefundStore(db);
  const payoutRecords = new PayoutStore(db);
  const payoutSchedules = new PayoutScheduleStore(db);
  const receipts = new ReceiptStore(db);
  const statements = new StatementStore(db);
  const touristTaxes = new TouristTaxStore(db);
  const provider =
    paymentProviderUrl === undefined || paymentProviderKey === undefined
      ? undefined
      : new PaymentProvider(paymentProviderUrl, paymentProviderKey);
  // The refunds run before the payouts, so that a refund asked for now holds back the payout of its booking, not the next.
  const jobs = new JobRunner(
    [
      () => bookings.settle(),
      ...(provider === undefined
        ? []
        : [() => refundOwedPayments(refunds, provider), () => payOwedHosts(payoutRecords, refunds, provider)]),
    ],
    jobsIntervalSeconds * 1000,
    error => process.stderr.write(`a job failed: ${error instanceof Error ? error.message : String(error)}\n`),
  );

  const server = Fastify();
  server.addHook('onClose', async () => {
    // The jobs stop first, so that none is running when the database closes; then the sender, so that a notice accepted
    // as it stops is marked before it does.
    await jobs.stop();
    await notices.stop();
    await db.close();
  });
  await server.register(cors);
  await server.register(
    async api => {
      registerAccountRoutes(api, accounts);
      registerTravellerExportRoutes(api, accounts, bookings, payments, quotes, holds, favourites, receipts);
      registerListingRoutes(api, listings, accounts, organisations);
      registerPromotionCodeRoutes(api, promotionCodes, listings, accounts, organisations);
      registerQuoteRoutes(api, quotes, listings, promotionCodes, accounts, quoteTtlSeconds);
      registerBookingRoutes(
        api,
        bookings,
        quotes,
        promotionCodes,
        listings,
        holds,
        accounts,
        bookingRequestTtlSeconds,
        notices,
        organisations,
        payments,
        provider,
      );
      registerFavouriteRoutes(api, favourites, listings, accounts, organisations);
      registerHoldRoutes(api, holds, listings, accounts, holdTtlSeconds);
      registerHostRoutes(api, bookings, listings, accounts, payments);
      registerOrganisationRoutes(api, organisations, listings, accounts);
      registerPayoutAccountRoutes(api, payouts, provider, accounts);
      registerPayoutRoutes(api, payoutRecords, accounts);
      registerPayoutScheduleRoutes(api, payoutSchedules, accounts);
      registerReceiptRoutes(api, receipts, accounts);
      registerStatementRoutes(api, statements, accounts);
      registerEarningsRoutes(api, statements, accounts);
      registerTouristTaxRoutes(api, touristTaxes, accounts);
      registerReconciliationRoutes(api, parseAdminEmails(adminEmails), statements, accounts, provider);
      await registerPaymentWebhookRoutes(
        api,
        payouts,
        payments,
        refunds,
        payoutRecords,
        webhookEvents,
        paymentWebhookSecret,
        () => bookings.settle(),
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
      // Notices a stop left unaccepted are sent again now.
      notices.wake();
      jobs.start();
    },
    async stop() {
      await server.close();
    },
    runJobs() {
      return jobs.run();
    },
  };
}
