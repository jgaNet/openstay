import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { Accounts } from './accounts/accounts';
import { registerAccountRoutes } from './accounts/routes';
import { Bookings, bookingRequestTtlFromEnvironment } from './bookings/bookings';
import { registerBookingRoutes } from './bookings/routes';
import { openDatabase } from './database';
import { useErrorHandler } from './http';
import { Listings } from './listings/listings';
import { registerListingRoutes } from './listings/routes';
import { Quotes, quoteTtlFromEnvironment } from './quotes/quotes';
import { registerQuoteRoutes } from './quotes/routes';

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
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What the
 * application keeps is in the SQLite file at `databasePath` (`DATABASE_PATH`, `data/openstay.db` by default).
 * A quote is valid for `quoteTtlSeconds` (`QUOTE_TTL_SECONDS`, 1800 by default). A booking request waits for its host
 * for `bookingRequestTtlSeconds` (`BOOKING_REQUEST_TTL_SECONDS`, 86400 by default).
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'data/openstay.db',
  quoteTtlSeconds = quoteTtlFromEnvironment(process.env.QUOTE_TTL_SECONDS),
  bookingRequestTtlSeconds = bookingRequestTtlFromEnvironment(process.env.BOOKING_REQUEST_TTL_SECONDS),
}: {
  apiPrefix?: string;
  port?: number;
  databasePath?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
} = {}): Promise<Application> {
  const database = openDatabase(databasePath);
  const accounts = new Accounts(database);
  const listings = new Listings(database);
  const quotes = new Quotes(database, listings, quoteTtlSeconds);
  const bookings = new Bookings(database, listings, quotes, bookingRequestTtlSeconds);

  const server = Fastify();
  await server.register(cors);
  await server.register(
    async instance => {
      useErrorHandler(instance);
      registerAccountRoutes(instance, accounts);
      registerListingRoutes(instance, accounts, listings);
      registerQuoteRoutes(instance, accounts, quotes);
      registerBookingRoutes(instance, accounts, bookings);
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
      database.close();
    },
  };
}
