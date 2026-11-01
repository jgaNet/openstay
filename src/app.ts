import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { AccountStore } from './accounts/account-store';
import { registerAccountRoutes } from './accounts/accounts.routes';
import { BookingStore } from './bookings/booking-store';
import { registerBookingRoutes } from './bookings/bookings.routes';
import { openDatabase } from './database';
import { ListingStore } from './listings/listing-store';
import { registerListingRoutes } from './listings/listings.routes';
import { QuoteStore } from './quotes/quote-store';
import { registerQuoteRoutes } from './quotes/quotes.routes';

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
 * `bookingRequestTtlSeconds` seconds (`BOOKING_REQUEST_TTL_SECONDS`, or 86400).
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'openstay.db',
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || 1800),
  bookingRequestTtlSeconds = Number(process.env.BOOKING_REQUEST_TTL_SECONDS || 86400),
}: {
  apiPrefix?: string;
  port?: number;
  databasePath?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
} = {}): Promise<Application> {
  if (!Number.isInteger(quoteTtlSeconds) || quoteTtlSeconds < 1) {
    throw new Error(`QUOTE_TTL_SECONDS must be a whole number of seconds, at least 1 (got ${quoteTtlSeconds})`);
  }
  if (!Number.isInteger(bookingRequestTtlSeconds) || bookingRequestTtlSeconds < 1) {
    throw new Error(
      `BOOKING_REQUEST_TTL_SECONDS must be a whole number of seconds, at least 1 (got ${bookingRequestTtlSeconds})`,
    );
  }
  const db = openDatabase(databasePath);
  const accounts = new AccountStore(db);
  const listings = new ListingStore(db);
  const quotes = new QuoteStore(db);
  const bookings = new BookingStore(db);

  const server = Fastify();
  server.addHook('onClose', async () => {
    db.close();
  });
  await server.register(cors);
  await server.register(
    async api => {
      registerAccountRoutes(api, accounts);
      registerListingRoutes(api, listings, accounts);
      registerQuoteRoutes(api, quotes, listings, accounts, quoteTtlSeconds);
      registerBookingRoutes(api, bookings, quotes, listings, accounts, bookingRequestTtlSeconds);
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
    },
    async stop() {
      await server.close();
    },
  };
}
