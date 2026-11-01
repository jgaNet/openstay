import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { accountRoutes } from './accounts/routes';
import { Database, openDatabase } from './database';
import { replyWithError } from './http';
import { listingRoutes } from './listings/routes';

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
 * knows is kept in the SQLite file at `databasePath` (`DATABASE_PATH`, by default `openstay.db`).
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databasePath = process.env.DATABASE_PATH || 'openstay.db',
}: { apiPrefix?: string; port?: number; databasePath?: string } = {}): Promise<Application> {
  const database = openDatabase(databasePath);
  const server = Fastify();
  server.setErrorHandler(replyWithError);
  await server.register(cors);
  await server.register(
    async api => {
      await api.register(accountRoutes(database));
      await api.register(listingRoutes(database));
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
    },
    async stop() {
      await server.close();
      if (database.isOpen) database.close();
    },
  };
}
