import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyInstance } from 'fastify';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** Where the metrics are read, on their own port, which no ingress publishes (ADR 211). */
export const METRICS_PATH = '/metrics';

/** The latency buckets, in seconds: the objective (p95 under 500 ms) falls on one of them. */
const LATENCY_BUCKETS = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30];
const WAIT_BUCKETS = [0.001, 0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

/** A counted quantity read from the database at each scrape, and the statement that reads it. */
interface Count {
  name: string;
  help: string;
  read: () => Promise<number>;
}

/**
 * What the operators watch (ADR 211), and nothing of anyone: no id, no address, no amount, no text. Each request is counted by its
 * method, its route's template (`/bookings/:id`, never the id) and its status; a request no route answers is `unmatched`. The
 * database says how long a write transaction waited for its connection and the write lock, and how long it held them, and how many
 * connections its pool has, idle and waited for. At each scrape it is asked how many outbox entries wait, approvals run, requests to
 * the provider have no certain answer or are held, and calendar conflicts stand.
 */
export class Metrics {
  readonly registry = new Registry();

  constructor() {
    collectDefaultMetrics({ register: this.registry, prefix: 'akoste_' });
  }

  /** Times every request the API answers. */
  observeRequests(fastify: FastifyInstance): void {
    const duration = new Histogram({
      name: 'akoste_http_request_duration_seconds',
      help: 'How long the API took to answer, by method, route template and status.',
      labelNames: ['method', 'route', 'status'] as const,
      buckets: LATENCY_BUCKETS,
      registers: [this.registry],
    });
    fastify.addHook('onResponse', async (request, reply) => {
      duration.observe(
        { method: request.method, route: request.routeOptions.url ?? 'unmatched', status: String(reply.statusCode) },
        reply.elapsedTime / 1000,
      );
    });
  }

  /** What the database says of its transactions and connections, and the counts read from it at each scrape. */
  observeDatabase(database: PostgresDatabase, counts: Count[]): void {
    const waited = new Histogram({
      name: 'akoste_db_write_wait_seconds',
      help: 'How long a write transaction waited for a connection and the write lock.',
      buckets: WAIT_BUCKETS,
      registers: [this.registry],
    });
    const held = new Histogram({
      name: 'akoste_db_write_held_seconds',
      help: 'How long a write transaction held its connection and the write lock, by how it ended.',
      labelNames: ['outcome'] as const,
      buckets: WAIT_BUCKETS,
      registers: [this.registry],
    });
    database.observe({
      transactionBegan: seconds => waited.observe(seconds),
      transactionEnded: (seconds, outcome) => held.observe({ outcome }, seconds),
    });
    new Gauge({
      name: 'akoste_db_connections',
      help: 'The connections of the pool: all of them, the idle ones, and the requests waiting for one.',
      labelNames: ['state'] as const,
      registers: [this.registry],
      collect() {
        const { total, idle, waiting } = database.connections;
        this.set({ state: 'total' }, total);
        this.set({ state: 'idle' }, idle);
        this.set({ state: 'waiting' }, waiting);
      },
    });
    const failed = new Counter({
      name: 'akoste_metrics_read_failures_total',
      help: 'The counts a scrape could not read from the database.',
      labelNames: ['metric'] as const,
      registers: [this.registry],
    });
    for (const count of counts) {
      new Gauge({
        name: count.name,
        help: count.help,
        registers: [this.registry],
        async collect() {
          try {
            this.set(await count.read());
          } catch {
            failed.inc({ metric: count.name });
          }
        },
      });
    }
  }

  /** Serves the metrics at `port` on `host`; resolves with the server once it listens. */
  async serve(port: number, host: string): Promise<Server> {
    const server = createServer(async (request, response) => {
      if (request.method !== 'GET' || request.url !== METRICS_PATH) {
        response.writeHead(404).end();
        return;
      }
      const text = await this.registry.metrics();
      response.writeHead(200, { 'content-type': this.registry.contentType }).end(text);
    });
    await new Promise<void>(resolve => server.listen(port, host, resolve));
    return server;
  }
}

/** The address a metrics server listens at. */
export function addressOf(server: Server): string {
  const { address, port } = server.address() as AddressInfo;
  return `http://${address.includes(':') ? `[${address}]` : address}:${port}`;
}

/** The counts Akoste's operators watch, read from the database at each scrape (ADR 211). */
export function akosteCounts(
  database: PostgresDatabase,
  providerRequests: { counts(): Promise<{ uncertain: number; held: number }> },
): Count[] {
  const count = (sql: string) => async () => (await database.get<{ n: number }>(sql))?.n ?? 0;
  return [
    {
      name: 'akoste_outbox_waiting',
      help: 'The outbox entries not yet published.',
      read: count('SELECT COUNT(*) AS n FROM architecture.outbox'),
    },
    {
      name: 'akoste_approvals_running',
      help: 'The approvals whose operation was started and has not ended.',
      read: count(
        'SELECT COUNT(*) AS n FROM accounts.approvals WHERE used_at IS NOT NULL AND executed_at IS NULL AND refused_at IS NULL AND failed_at IS NULL',
      ),
    },
    {
      name: 'akoste_provider_requests_uncertain',
      help: 'The requests to the payment provider with no certain answer.',
      read: async () => (await providerRequests.counts()).uncertain,
    },
    {
      name: 'akoste_provider_requests_held',
      help: 'The requests to the payment provider held for an administrator to reconcile (ADR 206).',
      read: async () => (await providerRequests.counts()).held,
    },
    {
      name: 'akoste_calendar_conflicts',
      help: 'The outside calendar events that overlap a booking.',
      read: count('SELECT COUNT(*) AS n FROM booking.calendar_conflicts'),
    },
  ];
}
