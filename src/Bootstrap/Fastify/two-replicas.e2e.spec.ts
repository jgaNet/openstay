import { Client } from 'pg';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';
import { LEADER_LOCK } from '@Architecture/Infrastructure/Postgres/PostgresLeadership';

/**
 * Two replicas of the API on one database, as production runs them (ADR 220): a request may reach either, so what one leaves for the
 * next is in the database; when one stops mid-flow — a rolling update, a node lost — the other answers, leads the sweeps and relays
 * what is left. Each replica is a whole application: its own pool, its own bus, its own leadership.
 */
let databaseUrl: string;
let first: FastifyApplication;
let second: FastifyApplication;
const running = new Set<FastifyApplication>();

const replica = async () => {
  const app = await createApplication({
    databaseUrl,
    writeLocks: 'resources',
    jobsIntervalSeconds: 1,
    mailFrom: 'Akoste <akoste@replicas.test>',
    mailer: async () => undefined,
  });
  await app.start(0);
  running.add(app);
  return app;
};
const api = (app: FastifyApplication) => `${app.address}/${app.apiPrefix}`;

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  // The first leads before the second starts: when it stops, the lead must move.
  first = await replica();
  await until(leaders, pids => pids.length === 1);
  second = await replica();
});
afterAll(async () => {
  await Promise.all([...running].map(app => app.stop()));
});

const request = (app: FastifyApplication, method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api(app)}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

/** Follows an operation on `app` until it ends: every reading must find it, never a 404. */
async function settledOn(app: FastifyApplication, operationId: string, token?: string): Promise<Settled> {
  for (const until = Date.now() + 15_000; Date.now() < until;) {
    const response = await fetch(`${api(app)}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    expect(response.status).toBe(200);
    const record = (await response.json()) as Settled;
    if (record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The operation never ended');
}

let accounts = 0;
/** Signs up on `on`, follows the operation on `followOn`. */
async function signUp(
  on: FastifyApplication,
  followOn: FastifyApplication,
): Promise<{ email: string; status: string }> {
  accounts += 1;
  const email = `replica-${accounts}@example.com`;
  const accepted = await request(on, 'POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  expect(accepted.status).toBe(202);
  const { operationId } = (await accepted.json()) as { operationId: string };
  return { email, status: (await settledOn(followOn, operationId)).status };
}

/** The pids holding the leader's lock: one replica leads, at most. */
async function leaders(): Promise<number[]> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ pid: number }>(
      `SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND granted`,
      [LEADER_LOCK],
    );
    return rows.map(row => row.pid);
  } finally {
    await client.end();
  }
}

async function until<T>(read: () => Promise<T>, holds: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (const deadline = Date.now() + 15_000; !holds(value) && Date.now() < deadline;) {
    await new Promise(resolve => setTimeout(resolve, 50));
    value = await read();
  }
  if (!holds(value)) throw new Error('The condition never held');
  return value;
}

it('finds an operation on the other replica as soon as the first answered 202', async () => {
  const outcomes = await Promise.all(
    Array.from({ length: 10 }, (_, i) => signUp(i % 2 ? first : second, i % 2 ? second : first)),
  );
  expect(outcomes.map(outcome => outcome.status)).toEqual(Array(10).fill('SUCCESS'));
});

it('signs in on one replica an account made on the other', async () => {
  const { email } = await signUp(first, first);
  const signedIn = await request(second, 'POST', '/accounts/login', { email, password: 'a-long-password' });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  expect((await request(first, 'GET', '/accounts/me', undefined, token)).status).toBe(200);
});

it('leads with one replica at a time, and with the other once the leader stops mid-flow', async () => {
  const [leader] = await until(leaders, pids => pids.length === 1);
  expect(await serving()).toBe(2);

  // A command accepted by the leader, which stops before anyone followed it, as a rolling update stops it.
  accounts += 1;
  const email = `replica-${accounts}@example.com`;
  const accepted = await request(first, 'POST', '/accounts', {
    email,
    password: 'a-long-password',
    roles: ['traveller'],
  });
  expect(accepted.status).toBe(202);
  const { operationId } = (await accepted.json()) as { operationId: string };
  await first.stop();
  running.delete(first);

  // The other replica takes the lead, says how the command ended, and answers what comes next.
  await until(leaders, pids => pids.length === 1 && pids[0] !== leader);
  expect(await serving()).toBe(1);
  expect((await settledOn(second, operationId)).status).toBe('SUCCESS');
  expect((await request(second, 'POST', '/accounts/login', { email, password: 'a-long-password' })).status).toBe(200);
  expect((await signUp(second, second)).status).toBe('SUCCESS');
});

/** How many replicas serve, by their leadership's connection (ADR 220). */
async function serving(): Promise<number> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ serving: string }>(
      `SELECT count(*) AS serving FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'akoste-serving'`,
    );
    return Number(rows[0]!.serving);
  } finally {
    await client.end();
  }
}
