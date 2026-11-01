import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { AccountStore } from './accounts/account-store';
import { registerAccountRoutes } from './accounts/accounts.routes';
import { openDatabase } from './database';
import { ListingStore } from './listings/listing-store';
import { registerListingRoutes } from './listings/listings.routes';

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
 * knows is kept in the SQLite file at `databasePath` (`DATABASE_PATH`, or `openstay.db`; `:memory:` for none).
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'openstay.db',
}: { apiPrefix?: string; port?: number; databasePath?: string } = {}): Promise<Application> {
  const db = openDatabase(databasePath);
  const accounts = new AccountStore(db);
  const listings = new ListingStore(db);

  const server = Fastify();
  server.addHook('onClose', async () => {
    db.close();
  });
  await server.register(cors);
  await server.register(
    async api => {
      registerAccountRoutes(api, accounts);
      registerListingRoutes(api, listings, accounts);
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
