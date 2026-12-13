import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Booking runs on Port Ouvert's now (request 57): the machine's time plus `CLOCK_OFFSET_DAYS` days. A booking is made, owes its payment
 * and holds its nights on that clock, and a traveller's closed account (Accounts' word) releases their holds at that same now. The
 * application runs thirty days ahead of the machine.
 */
const OFFSET_DAYS = 30;
const DAY_MS = 86_400_000;

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ clockOffsetDays: OFFSET_DAYS });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: Record<string, unknown> | string; error?: unknown };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Makes an account through Accounts, and answers its token and the id that very request answered. */
async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  const made = await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token, id: made.result as string };
}

async function instantListing(token: string): Promise<string> {
  const id = (
    (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Porto',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
        },
        token,
      )
    ).result as { id: string }
  ).id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

/** An instant on Port Ouvert's clock is at least this: the machine's time, moved by the offset, a day of slack aside. */
const onOpenStaysClock = (iso: string, since: number) =>
  expect(new Date(iso).getTime()).toBeGreaterThanOrEqual(since + (OFFSET_DAYS - 1) * DAY_MS);

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('Accounts → Booking', () => {
  it("makes the traveller's booking on Port Ouvert's now, found by the id Accounts answered", async () => {
    const since = Date.now();
    const host = await account('host-clock-1@example.com', ['host']);
    const traveller = await account('traveller-clock-1@example.com', ['traveller']);
    const listingId = await instantListing(host.token);

    const quoteId = (
      (
        await command(
          'POST',
          '/quotes',
          { listingId, checkIn: '2027-07-02', checkOut: '2027-07-05', guests: 2 },
          traveller.token,
        )
      ).result as { id: string }
    ).id;
    const booked = await command('POST', '/bookings', { quoteId }, traveller.token);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = (booked.result as { id: string }).id;

    const read = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()) as {
      travellerId: string;
      payment: { dueBy: string } | null;
    };
    expect(read.travellerId).toBe(traveller.id);
    onOpenStaysClock(read.payment!.dueBy, since);

    const history = (await (
      await request('GET', `/bookings/${bookingId}/history`, undefined, traveller.token)
    ).json()) as { status: string; at: string }[];
    expect(history[0].status).toBe('confirmed');
    onOpenStaysClock(history[0].at, since);
  }, 30000);

  it("holds nights on Port Ouvert's now, and releases them at that now once the traveller closes their account", async () => {
    const since = Date.now();
    const host = await account('host-clock-2@example.com', ['host']);
    const closing = await account('traveller-clock-2@example.com', ['traveller']);
    const another = await account('another-clock-2@example.com', ['traveller']);
    const listingId = await instantListing(host.token);
    const stay = { listingId, checkIn: '2027-08-02', checkOut: '2027-08-05', guests: 2 };

    expect((await command('POST', '/holds', stay, closing.token)).status).toBe('SUCCESS');
    const holds = (await (await request('GET', '/holds/mine', undefined, closing.token)).json()) as {
      listingId: string;
      expiresAt: string;
    }[];
    expect(holds.map(hold => hold.listingId)).toEqual([listingId]);
    onOpenStaysClock(holds[0].expiresAt, since);
    expect((await command('POST', '/holds', stay, another.token)).status).not.toBe('SUCCESS');

    expect((await command('POST', '/accounts/me/close', undefined, closing.token)).status).toBe('SUCCESS');

    let taken = await command('POST', '/holds', stay, another.token);
    for (let attempt = 0; attempt < 200 && taken.status !== 'SUCCESS'; attempt++) {
      await pause(20);
      taken = await command('POST', '/holds', stay, another.token);
    }
    expect(taken.status).toBe('SUCCESS');
  }, 30000);
});
