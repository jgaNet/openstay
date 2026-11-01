import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { accountRoutes } from './accounts/routes';
import { bookingRoutes } from './bookings/routes';
import { Database, openDatabase } from './database';
import { replyWithError } from './http';
import { listingRoutes } from './listings/routes';
import { NoticeSender } from './notifications/notices';
import { quoteRoutes } from './quotes/routes';

/** The running application: what the server entry point and the tests start and stop. */
export interface Application {
  readonly server: FastifyInstance;
  readonly apiPrefix: string;
  readonly database: Database;
  /** `http://host:port` once started. */
  readonly address: string;
  start(port?: number): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What it
 * knows is kept in the SQLite file at `databasePath` (`DATABASE_PATH`, by default `openstay.db`). A quote is
 * valid for `quoteTtlSeconds` (`QUOTE_TTL_SECONDS`, by default 1800). A request to book waits for its host
 * `bookingRequestTtlSeconds` (`BOOKING_REQUEST_TTL_SECONDS`, by default 86400). With `notifyUrl` (`NOTIFY_URL`),
 * every new booking or request is recorded with a notice to its host, posted there until it is accepted.
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'openstay.db',
  quoteTtlSeconds = Number(process.env.QUOTE_TTL_SECONDS || 1800),
  bookingRequestTtlSeconds = Number(process.env.BOOKING_REQUEST_TTL_SECONDS || 86400),
  notifyUrl = process.env.NOTIFY_URL || undefined,
}: {
  apiPrefix?: string;
  port?: number;
  databasePath?: string;
  quoteTtlSeconds?: number;
  bookingRequestTtlSeconds?: number;
  notifyUrl?: string;
} = {}): Promise<Application> {
  if (!Number.isFinite(quoteTtlSeconds) || quoteTtlSeconds <= 0) {
    throw new Error('QUOTE_TTL_SECONDS must be a number of seconds above 0');
  }
  if (!Number.isFinite(bookingRequestTtlSeconds) || bookingRequestTtlSeconds <= 0) {
    throw new Error('BOOKING_REQUEST_TTL_SECONDS must be a number of seconds above 0');
  }
  if (notifyUrl !== undefined && !URL.canParse(notifyUrl)) throw new Error('NOTIFY_URL must be a URL');
  const database = openDatabase(databasePath);
  const notices = notifyUrl === undefined ? undefined : new NoticeSender(database, notifyUrl);
  const server = Fastify();
  server.setErrorHandler(replyWithError);
  await server.register(cors);
  await server.register(
    async api => {
      await api.register(accountRoutes(database));
      await api.register(listingRoutes(database));
      await api.register(quoteRoutes(database, { ttlSeconds: quoteTtlSeconds }));
      await api.register(bookingRoutes(database, { requestTtlSeconds: bookingRequestTtlSeconds, notices }));
    },
    { prefix: `/${apiPrefix}` },
  );

  let address = '';
  return {
    server,
    apiPrefix,
    database,
    get address() {
      return address;
    },
    async start(listenOn = port) {
      address = await server.listen({ port: listenOn, host: '127.0.0.1' });
      notices?.start();
    },
    async stop() {
      await server.close();
      await notices?.stop();
      if (database.isOpen) database.close();
    },
  };
}
