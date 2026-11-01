import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { Accounts } from './accounts/accounts';
import { accountRoutes } from './accounts/routes';
import { bookingRoutes } from './bookings/routes';
import { Bookings } from './bookings/bookings';
import { openDatabase } from './database';
import { Listings } from './listings/listings';
import { listingRoutes } from './listings/routes';
import { checkQuoteTtl, DEFAULT_QUOTE_TTL_SECONDS, Quotes } from './quotes/quotes';
import { quoteRoutes } from './quotes/routes';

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
 * application keeps is stored in the SQLite file at `databasePath` (`DATABASE_PATH` by default). A quote
 * stays valid for `quoteTtlSeconds` (`QUOTE_TTL_SECONDS` by default, 1800).
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'openstay.db',
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || DEFAULT_QUOTE_TTL_SECONDS),
}: {
  apiPrefix?: string;
  port?: number;
  databasePath?: string;
  quoteTtlSeconds?: number;
} = {}): Promise<Application> {
  // Body fields keep their JSON types: a number sent where a string is due is refused, not converted.
  const server = Fastify({ ajv: { customOptions: { coerceTypes: false } } });
  checkQuoteTtl(quoteTtlSeconds);
  const database = openDatabase(databasePath);
  server.addHook('onClose', async () => {
    database.close();
  });

  const accounts = new Accounts(database);
  const listings = new Listings(database);
  const quotes = new Quotes(database, listings, quoteTtlSeconds);
  const bookings = new Bookings(database, listings, quotes);
  await server.register(cors);
  await server.register(
    async routes => {
      await routes.register(accountRoutes, { accounts });
      await routes.register(listingRoutes, { accounts, listings });
      await routes.register(quoteRoutes, { accounts, quotes });
      await routes.register(bookingRoutes, { accounts, listings, bookings });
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
