import { randomUUID } from 'node:crypto';
import { serialize } from 'node:v8';

import { Client } from 'pg';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';
import { LEADER_LOCK } from '@Architecture/Infrastructure/Postgres/PostgresLeadership';
import { WAKE_CHANNEL } from '@Architecture/Infrastructure/Postgres/PostgresWakeUps';

/**
 * The processes sharing a database wake each other (ADR 221), over two whole applications whose timer ticks once an hour: what they
 * do within seconds, only a wake-up can have made them do.
 */
let databaseUrl: string;
const running = new Set<FastifyApplication>();

const replica = async () => {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 3600,
    mailFrom: 'Akoste <akoste@replicas.test>',
    mailer: async () => undefined,
  });
  await app.start(0);
  running.add(app);
  return app;
};

beforeEach(async () => {
  databaseUrl = await createEphemeralUrl();
});
afterEach(async () => {
  await Promise.all([...running].map(app => app.stop()));
  running.clear();
});

async function sql<R>(text: string, ...params: unknown[]): Promise<R[]> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as R[];
  } finally {
    await client.end();
  }
}

const wake = (wakeUp: string, from: string) =>
  sql('SELECT pg_notify($1, $2)', WAKE_CHANNEL, JSON.stringify({ wakeUp, from }));

const leaders = async () =>
  (
    await sql<{ pid: number }>(
      `SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted`,
      LEADER_LOCK,
    )
  ).map(row => row.pid);

async function until<T>(read: () => Promise<T>, holds: (value: T) => boolean, ms = 5_000): Promise<T> {
  let value = await read();
  for (const deadline = Date.now() + ms; !holds(value) && Date.now() < deadline;) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!holds(value)) throw new Error('The condition never held');
  return value;
}

it('runs at once a command another process gave back as it stopped, long before its claim would have lapsed', async () => {
  const app = await replica();
  const id = randomUUID();
  await sql(
    `INSERT INTO architecture.commands (id, name, payload, trace_id, auth, claimed_by, claimed_until)
     VALUES ($1, 'RequestPasswordResetCommandEvent', $2, 'trace-given-back', '{}', 'stopping-process', now() + interval '5 minutes')`,
    id,
    serialize({ email: 'nobody@example.com' }),
  );
  // The process that stops gives it back and wakes the others, as its close does.
  await sql(`UPDATE architecture.commands SET claimed_until = now() - interval '1 second' WHERE id = $1`, id);
  await wake('commands', 'stopping-process');

  const operation = await until(
    async () =>
      (await fetch(`${app.address}/${app.apiPrefix}/operations/${id}`)).json() as Promise<{ status?: string }>,
    body => body.status === 'SUCCESS' || body.status === 'ERROR',
  );
  expect(operation.status).toBe('SUCCESS');
  await until(
    () => sql('SELECT id FROM architecture.commands WHERE id = $1', id),
    rows => rows.length === 0,
  );
}, 30_000);

/** How many times the sweeps ran: each run records the operation of its first command. */
async function sweeps(): Promise<number> {
  const [{ schema }] = await sql<{ schema: string }>(
    `SELECT table_schema AS schema FROM information_schema.tables WHERE table_name = 'tracker_operations'`,
  );
  const [{ count }] = await sql<{ count: string }>(
    `SELECT count(*) AS count FROM ${schema}.tracker_operations WHERE name LIKE 'ExpireBookingRequests%'`,
  );
  return Number(count);
}

it('runs the sweeps at once on the process that takes the lead the leader let go, without waiting for a tick', async () => {
  const first = await replica();
  // The timer ticks once an hour: a wake-up makes the first ask for the lead, take it and sweep.
  await wake('leader', 'test');
  const [leader] = await until(leaders, pids => pids.length === 1);
  await until(sweeps, count => count === 1);
  await replica();

  await first.stop();
  running.delete(first);
  await until(leaders, pids => pids.length === 1 && pids[0] !== leader);
  expect(await until(sweeps, count => count === 2)).toBe(2);
}, 30_000);
