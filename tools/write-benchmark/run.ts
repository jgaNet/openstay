/**
 * The write benchmark (ADR 212): what the one write lock (7101, ADR 44) costs, measured before anything replaces it, and measured
 * again after with the same command. It starts Akoste on a database of its own, with its metrics on, seeds hosts, listings and
 * travellers over HTTP, and runs two loads, each as clients asking at the same time:
 * - apart: each client books nights of its own listing, so no two of them need the same aggregate: what a lock per resource
 *   would let run side by side;
 * - together: every client asks for the same nights of one listing, so one booking is right and the others are refused: what
 *   the conflicts cost and how they are answered.
 * For each it says the operations per second, the time a client waited for each outcome (p50, p95, p99), how long a write
 * transaction waited for the lock and held it (from the API's metrics, ADR 211), the write transactions per operation and the
 * share of the time the lock was held, the rows the database wrote per operation (pg_stat_database), and the outcomes by name.
 *
 * Usage: yarn bench:writes [clients=16] [stays per client=8] [out.json] [nights blocked per calendar=0]
 * The database server is TEST_DATABASE_URL's (or DATABASE_URL's); the database it makes is dropped at the end.
 */
import { writeFileSync } from 'node:fs';

import pg from 'pg';

import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

const [clientsArg = '16', staysArg = '8', out, blockedArg = '0'] = process.argv.slice(2);
const CLIENTS = Number(clientsArg);
const STAYS = Number(staysArg);
/** The nights each listing's host blocks first, after the stays: how full a calendar is when it is written (F03). */
const BLOCKED = Number(blockedArg);

type Settled = { status: string; result?: { id: string }; error?: string };

const quiet = {
  info: () => undefined,
  debug: () => undefined,
  warn: (message: string) => process.stderr.write(`${message}\n`),
  error: (message: string, meta?: unknown) => process.stderr.write(`${message} ${JSON.stringify(meta ?? '')}\n`),
};

const url = await createEphemeralUrl();
const app = await createApplication({ databaseUrl: url, metricsPort: 0, rateLimits: false, logger: quiet });
await app.start(0);
const api = `${app.address}/${app.apiPrefix}`;

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 6000; attempt++) {
    const record = (await (await request('GET', `/operations/${operationId}`, undefined, token)).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  throw new Error('An operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  if (accepted.status !== 202)
    throw new Error(`${method} ${path} answered ${accepted.status}: ${await accepted.text()}`);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  await command('POST', '/accounts', { email, password: 'a-long-password', roles });
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function listing(token: string, n: number): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: `Place ${n}`,
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  if (drafted.status !== 'SUCCESS') throw new Error(`A listing was not drafted: ${drafted.error}`);
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

/** A quote then a booking of it: the client's time is until the booking's outcome. */
async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<Settled> {
  const quote = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
  if (quote.status !== 'SUCCESS') return quote;
  return command('POST', '/bookings', { quoteId: quote.result!.id }, token);
}

/** A night `offset` days after the first one asked, a fortnight from now: inside any booking window. */
const FIRST = Math.floor(Date.now() / 86_400_000) + 14;
const day = (offset: number) => new Date((FIRST + offset) * 86_400_000).toISOString().slice(0, 10);

/** The database's own counts: transactions and rows written, read after its statistics are flushed. */
async function databaseCounts(): Promise<Record<string, number>> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await new Promise(resolve => setTimeout(resolve, 1200));
  const { rows } = await client.query(
    `SELECT tup_inserted, tup_updated, tup_deleted
       FROM pg_stat_database WHERE datname = current_database()`,
  );
  await client.end();
  return Object.fromEntries(Object.entries(rows[0] as Record<string, string>).map(([k, v]) => [k, Number(v)]));
}

type Histogram = { buckets: [number, number][]; sum: number; count: number };

/** A histogram of the API's metrics, its label sets added up. */
async function histogram(name: string): Promise<Histogram> {
  const text = await (await fetch(`${app.metricsAddress}/metrics`)).text();
  const buckets = new Map<number, number>();
  let sum = 0;
  let count = 0;
  for (const line of text.split('\n')) {
    const bucket = line.match(new RegExp(`^${name}_bucket\\{(?:[^}]*,)?le="([^"]+)"[^}]*\\} (\\S+)$`));
    if (bucket) {
      const le = bucket[1] === '+Inf' ? Infinity : Number(bucket[1]);
      buckets.set(le, (buckets.get(le) ?? 0) + Number(bucket[2]));
    } else if (line.startsWith(`${name}_sum`)) sum += Number(line.split(' ').at(-1));
    else if (line.startsWith(`${name}_count`)) count += Number(line.split(' ').at(-1));
  }
  return { buckets: [...buckets].sort((a, b) => a[0] - b[0]), sum, count };
}

const minus = (after: Histogram, before: Histogram): Histogram => ({
  buckets: after.buckets.map(([le, n]) => [le, n - (before.buckets.find(([l]) => l === le)?.[1] ?? 0)]),
  sum: after.sum - before.sum,
  count: after.count - before.count,
});

/** A quantile of a histogram, interpolated in its bucket as Prometheus does: as fine as the buckets. */
function quantile(h: Histogram, q: number): number {
  const rank = q * h.count;
  let lower = 0;
  let below = 0;
  for (const [le, n] of h.buckets) {
    if (n >= rank) return le === Infinity ? lower : lower + ((le - lower) * (rank - below)) / Math.max(n - below, 1);
    lower = le;
    below = n;
  }
  return lower;
}

const exact = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
};
const ms = (seconds: number) => Math.round(seconds * 10_000) / 10;

async function measure(load: string, work: () => Promise<{ outcome: Settled; seconds: number }[]>) {
  const before = {
    wait: await histogram('akoste_db_write_wait_seconds'),
    held: await histogram('akoste_db_write_held_seconds'),
  };
  const counts = await databaseCounts();
  const started = performance.now();
  const results = await work();
  const elapsed = (performance.now() - started) / 1000;
  const after = {
    wait: await histogram('akoste_db_write_wait_seconds'),
    held: await histogram('akoste_db_write_held_seconds'),
  };
  const counted = await databaseCounts();
  const wait = minus(after.wait, before.wait);
  const held = minus(after.held, before.held);
  const operations = results.length;
  const outcomes: Record<string, number> = {};
  for (const { outcome } of results) {
    const name = outcome.status === 'SUCCESS' ? 'SUCCESS' : `${outcome.status} ${outcome.error ?? ''}`.trim();
    outcomes[name] = (outcomes[name] ?? 0) + 1;
  }
  const seconds = results.map(r => r.seconds);
  const per = (key: string) => Math.round(((counted[key] - counts[key]) / operations) * 10) / 10;
  return {
    load,
    clients: CLIENTS,
    operations,
    seconds: Math.round(elapsed * 100) / 100,
    operationsPerSecond: Math.round((operations / elapsed) * 10) / 10,
    clientMs: { p50: ms(exact(seconds, 0.5)), p95: ms(exact(seconds, 0.95)), p99: ms(exact(seconds, 0.99)) },
    writeTransactions: wait.count,
    lockWaitMs: {
      mean: ms(wait.sum / Math.max(wait.count, 1)),
      p95: ms(quantile(wait, 0.95)),
      p99: ms(quantile(wait, 0.99)),
    },
    lockHeldMs: {
      mean: ms(held.sum / Math.max(held.count, 1)),
      p95: ms(quantile(held, 0.95)),
      p99: ms(quantile(held, 0.99)),
    },
    // Write transactions per operation, and the share of the time the lock was held: a transaction waits once it nears 1.
    writeTransactionsPerOperation: Math.round((wait.count / operations) * 10) / 10,
    lockOccupancy: Math.round((held.sum / elapsed) * 100) / 100,
    // The rows written per operation, the relays' and reactions' included; the reads (the clients' polling) write none.
    rowsPerOperation: { inserted: per('tup_inserted'), updated: per('tup_updated'), deleted: per('tup_deleted') },
    outcomes,
  };
}

const timed = async (run: () => Promise<Settled>) => {
  const started = performance.now();
  const outcome = await run();
  return { outcome, seconds: (performance.now() - started) / 1000 };
};

try {
  const hosts = await Promise.all(
    Array.from({ length: CLIENTS }, (_, i) => account(`host${i}@bench.example`, ['host'])),
  );
  const listings = await Promise.all(hosts.map((token, i) => listing(token, i)));
  if (BLOCKED > 0) {
    const from = STAYS * 6 + 7;
    await Promise.all(
      listings.map(async (id, i) => {
        const blocked = await command(
          'POST',
          `/listings/${id}/block`,
          { from: day(from), to: day(from + BLOCKED) },
          hosts[i],
        );
        if (blocked.status !== 'SUCCESS') throw new Error(`The nights were not blocked: ${blocked.error}`);
      }),
    );
  }
  const travellers = await Promise.all(
    Array.from({ length: CLIENTS }, (_, i) => account(`traveller${i}@bench.example`, ['traveller'])),
  );

  // apart: client i books STAYS stays of two nights in listing i, one after the other; the clients side by side.
  const apart = await measure('apart', async () =>
    (
      await Promise.all(
        travellers.map(async (token, i) => {
          const runs = [];
          for (let s = 0; s < STAYS; s++)
            runs.push(await timed(() => book(token, listings[i], day(s * 3), day(s * 3 + 2))));
          return runs;
        }),
      )
    ).flat(),
  );

  // together: STAYS rounds; in each, every client asks at once for the same two nights of listing 0 (new nights each round).
  const together = await measure('together', async () => {
    const runs = [];
    for (let s = 0; s < STAYS; s++) {
      runs.push(
        ...(await Promise.all(
          travellers.map(token =>
            timed(() => book(token, listings[0], day(STAYS * 3 + s * 3), day(STAYS * 3 + s * 3 + 2))),
          ),
        )),
      );
    }
    return runs;
  });

  const report = {
    at: new Date().toISOString(),
    clients: CLIENTS,
    stays: STAYS,
    blocked: BLOCKED,
    loads: [apart, together],
  };
  const json = JSON.stringify(report, null, 2);
  if (out) writeFileSync(out, json + '\n');
  process.stdout.write(`${json}\n`);
} finally {
  await app.stop();
  const admin = new pg.Client({
    connectionString:
      process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
  });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${new URL(url).pathname.slice(1)}" WITH (FORCE)`);
  await admin.end();
}
