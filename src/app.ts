import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { AccountStore } from './accounts/account-store';
import { registerAccountRoutes } from './accounts/accounts.routes';
import { BookingStore } from './bookings/booking-store';
import { registerBookingRoutes } from './bookings/bookings.routes';
import { openDatabase } from './database';
import { PaymentProvider } from './payments/payment-provider';
import { PayoutAccountStore } from './payments/payout-account-store';
import { WebhookEventStore } from './payments/webhook-events';
import { PaymentStore } from './payments/payment-store';
import { registerPayoutAccountRoutes } from './payments/payout-accounts.routes';
import { registerPaymentWebhookRoutes } from './payments/webhook.routes';
import { FavouriteStore } from './favourites/favourite-store';
import { registerFavouriteRoutes } from './favourites/favourites.routes';
import { HoldStore } from './holds/hold-store';
import { registerHoldRoutes } from './holds/holds.routes';
import { registerHostRoutes } from './hosts/hosts.routes';
import { OrganisationStore } from './organisations/organisation-store';
import { registerOrganisationRoutes } from './organisations/organisations.routes';
import { NoticeSender } from './notices/notice-sender';
import { NoticeStore } from './notices/notice-store';
import { ListingStore } from './listings/listing-store';
import { registerListingRoutes } from './listings/listings.routes';
import { QuoteStore } from './quotes/quote-store';
import { registerQuoteRoutes } from './quotes/quotes.routes';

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
}

/**
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What the application
 * knows is kept in the SQLite file at `databasePath` (`DATABASE_PATH`, or `openstay.db`; `:memory:` for none). A quote
 * is valid for `quoteTtlSeconds` seconds (`QUOTE_TTL_SECONDS`, or 1800). A request waits for its host for
 * `bookingRequestTtlSeconds` seconds (`BOOKING_REQUEST_TTL_SECONDS`, or 86400). Each new booking tells its host through
 * the notification service at `notifyUrl` (`NOTIFY_URL`), until the service accepts it; without one, nothing is sent.
 * A hold keeps its nights for `holdTtlSeconds` seconds (`HOLD_TTL_SECONDS`, or 900). Money goes through the payment
 * provider at `paymentProviderUrl` (`PAYMENT_PROVIDER_URL`), with the key `paymentProviderKey` (`PAYMENT_PROVIDER_KEY`,
 * required with a URL). Without a URL the application starts, and what needs the provider is refused. The provider's
 * webhooks at `/payments/webhook` are checked with `paymentWebhookSecret` (`PAYMENT_WEBHOOK_SECRET`); without one, none
 * is accepted.
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'openstay.db',
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || 1800),
  bookingRequestTtlSeconds = Number(process.env.BOOKING_REQUEST_TTL_SECONDS || 86400),
  notifyUrl = process.env.NOTIFY_URL || undefined,
  holdTtlSeconds = Number(process.env.HOLD_TTL_SECONDS || 900),
  paymentProviderUrl = process.env.PAYMENT_PROVIDER_URL || undefined,
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY || undefined,
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || undefined,
}: {
  apiPrefix?: string;
  port?: number;
  databasePath?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
  notifyUrl?: string;
  holdTtlSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
} = {}): Promise<Application> {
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
  if (notifyUrl !== undefined && !isHttpUrl(notifyUrl)) {
    throw new Error(`NOTIFY_URL must be an http or https URL (got ${notifyUrl})`);
  }
  if (paymentProviderUrl !== undefined && !isHttpUrl(paymentProviderUrl)) {
    throw new Error(`PAYMENT_PROVIDER_URL must be an http or https URL (got ${paymentProviderUrl})`);
  }
  if (paymentProviderUrl !== undefined && paymentProviderKey === undefined) {
    throw new Error('PAYMENT_PROVIDER_KEY must be set when PAYMENT_PROVIDER_URL is');
  }
  const db = openDatabase(databasePath);
  const accounts = new AccountStore(db);
  const listings = new ListingStore(db);
  const quotes = new QuoteStore(db);
  const bookings = new BookingStore(db);
  const favourites = new FavouriteStore(db);
  const holds = new HoldStore(db);
  const organisations = new OrganisationStore(db);
  const notices = new NoticeSender(new NoticeStore(db), notifyUrl);
  const payouts = new PayoutAccountStore(db);
  const payments = new PaymentStore(db);
  const webhookEvents = new WebhookEventStore(db);
  const provider =
    paymentProviderUrl === undefined || paymentProviderKey === undefined
      ? undefined
      : new PaymentProvider(paymentProviderUrl, paymentProviderKey);

  const server = Fastify();
  server.addHook('onClose', async () => {
    // The sender stops first: a notice accepted as it stops is marked before the database closes.
    await notices.stop();
    db.close();
  });
  await server.register(cors);
  await server.register(
    async api => {
      registerAccountRoutes(api, accounts);
      registerListingRoutes(api, listings, accounts, organisations);
      registerQuoteRoutes(api, quotes, listings, accounts, quoteTtlSeconds);
      registerBookingRoutes(
        api,
        bookings,
        quotes,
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
      await registerPaymentWebhookRoutes(api, payouts, payments, webhookEvents, paymentWebhookSecret);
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
    },
    async stop() {
      await server.close();
    },
  };
}
