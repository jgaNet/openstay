import cors from '@fastify/cors';
import Fastify, { FastifyError, FastifyInstance } from 'fastify';
import { accountRoutes } from './accounts';
import { bookingRoutes } from './bookings';
import { openDatabase } from './db';
import { holdRoutes } from './holds';
import { hostRoutes } from './hosts';
import { Refused } from './http';
import { listingRoutes } from './listings';
import { startNotifier } from './notifier';
import { organisationRoutes } from './organisations';
import { paymentRoutes } from './payments';
import { payoutRoutes } from './payouts';
import { reportRoutes } from './reports';
import { paymentProvider } from './provider';
import { startJobs } from './jobs';

/** The running application: what the server entry point and the tests start and stop. */
export interface Application {
  readonly server: FastifyInstance;
  readonly apiPrefix: string;
  /** `http://host:port` once started. */
  readonly address: string;
  start(port?: number): Promise<void>;
  stop(): Promise<void>;
}

const seconds = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * Builds the application. Every route is served under `/<apiPrefix>` (`/v1` by default). What it knows
 * is kept in the PostgreSQL database at `databaseUrl` (request 40); every command answers at once.
 */
export async function createApplication({
  apiPrefix = process.env.API_PREFIX || 'v1',
  port = Number(process.env.PORT || 10000),
  databaseUrl = process.env.DATABASE_URL,
  notifyUrl = process.env.NOTIFY_URL || undefined,
  quoteTtlSeconds = seconds(process.env.QUOTE_TTL_SECONDS, 1800),
  requestTtlSeconds = seconds(process.env.BOOKING_REQUEST_TTL_SECONDS, 86400),
  holdTtlSeconds = seconds(process.env.HOLD_TTL_SECONDS, 900),
  paymentTtlSeconds = seconds(process.env.PAYMENT_TTL_SECONDS, 3600),
  jobsIntervalSeconds = seconds(process.env.JOBS_INTERVAL_SECONDS, 60),
  paymentProviderUrl = process.env.PAYMENT_PROVIDER_URL || undefined,
  paymentProviderKey = process.env.PAYMENT_PROVIDER_KEY || undefined,
  webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || undefined,
  adminEmails = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean),
}: {
  apiPrefix?: string;
  port?: number;
  databaseUrl?: string;
  notifyUrl?: string;
  quoteTtlSeconds?: number;
  requestTtlSeconds?: number;
  holdTtlSeconds?: number;
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  webhookSecret?: string;
  adminEmails?: string[];
} = {}): Promise<Application> {
  if (!databaseUrl) throw new Error('DATABASE_URL names no database');
  const db = await openDatabase(databaseUrl);
  let notifier: ReturnType<typeof startNotifier> | undefined;
  let jobs: ReturnType<typeof startJobs> | undefined;
  const provider = paymentProvider(paymentProviderUrl, paymentProviderKey);
  const wake = () => jobs?.wake();

  const server = Fastify();
  await server.register(cors);
  server.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof Refused) return reply.code(error.status).send({ error: error.code });
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) return reply.code(status).send({ error: error.code ?? error.message });
    server.log.error(error);
    return reply.code(500).send({ error: 'internal' });
  });
  await server.register(
    async app => {
      accountRoutes(app, db);
      listingRoutes(app, db);
      bookingRoutes(app, db, {
        quoteTtlSeconds,
        requestTtlSeconds,
        notify: notifyUrl !== undefined,
        onNotice: () => notifier?.wake(),
        paymentTtlSeconds,
        onMoney: wake,
      });
      holdRoutes(app, db, { holdTtlSeconds });
      hostRoutes(app, db);
      organisationRoutes(app, db);
      payoutRoutes(app, db);
      reportRoutes(app, db, { provider, adminEmails });
      paymentRoutes(app, db, {
        provider,
        webhookSecret,
        wake,
      });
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
      if (notifyUrl) notifier = startNotifier(db, notifyUrl);
      jobs = startJobs(db, provider, jobsIntervalSeconds);
    },
    async stop() {
      await notifier?.stop();
      await jobs?.stop();
      await server.close();
      await db.close();
    },
  };
}
