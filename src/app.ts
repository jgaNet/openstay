import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { Accounts } from './accounts/accounts';
import { registerAccountRoutes } from './accounts/routes';
import { openDatabase } from './database';
import { useErrorHandler } from './http';
import { Listings } from './listings/listings';
import { registerListingRoutes } from './listings/routes';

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
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'data/openstay.db',
}: { apiPrefix?: string; port?: number; databasePath?: string } = {}): Promise<Application> {
  const database = openDatabase(databasePath);
  const accounts = new Accounts(database);
  const listings = new Listings(database);

  const server = Fastify();
  await server.register(cors);
  await server.register(
    async instance => {
      useErrorHandler(instance);
      registerAccountRoutes(instance, accounts);
      registerListingRoutes(instance, accounts, listings);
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
