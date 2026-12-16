import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Accounts → Booking, over HTTP (request 50, ADR 52): a traveller closes the account, and Booking releases the nights the traveller
 * held, so another traveller may hold them. Closing asks Booking whether a stay is to come on Akoste's now (request 57): the app runs
 * thirty days behind the machine, so a stay that ended on the machine is still to come, and its traveller's closing is refused.
 */
const OFFSET_DAYS = -30;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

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

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: unknown; error?: unknown }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: unknown; error?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Makes an account through Accounts: its token, and the id the sign-up answered. */
async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  const made = await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token, id: made.result as string };
}

async function publishedListing(token: string): Promise<string> {
  const created = await command(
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
  );
  const id = (created.result as { id: string }).id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

describe('Accounts → Booking', () => {
  it('closing an account releases the nights its traveller held, so another traveller may hold them', async () => {
    const host = await account('booking-host@example.com', ['host']);
    const closing = await account('booking-closing@example.com', ['traveller']);
    const another = await account('booking-another@example.com', ['traveller']);
    const listingId = await publishedListing(host.token);
    const stay = { listingId, checkIn: '2027-08-02', checkOut: '2027-08-05', guests: 2 };

    expect((await command('POST', '/holds', stay, closing.token)).status).toBe('SUCCESS');
    expect((await command('POST', '/holds', stay, another.token)).status).not.toBe('SUCCESS');

    expect((await request('POST', '/accounts/me/close', {}, closing.token)).status).toBe(200);

    let taken = await command('POST', '/holds', stay, another.token);
    for (let attempt = 0; attempt < 200 && taken.status !== 'SUCCESS'; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      taken = await command('POST', '/holds', stay, another.token);
    }
    expect(taken.status).toBe('SUCCESS');
  }, 30000);

  it("refuses a traveller's closing while a stay is to come on Akoste's now, and keeps the booking the request answered", async () => {
    const host = await account('booking-host-stay@example.com', ['host']);
    const traveller = await account('booking-traveller-stay@example.com', ['traveller']);
    const listingId = await publishedListing(host.token);

    const quote = await command(
      'POST',
      '/quotes',
      { listingId, checkIn: day(-10), checkOut: day(-7), guests: 2 },
      traveller.token,
    );
    expect(quote.status).toBe('SUCCESS');
    const booked = await command(
      'POST',
      '/bookings',
      { quoteId: (quote.result as { id: string }).id },
      traveller.token,
    );
    expect(booked.status).toBe('SUCCESS');
    const bookingId = (booked.result as { id: string }).id;

    const refused = await request('POST', '/accounts/me/close', {}, traveller.token);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: 'StayToCome' });
    expect(await (await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json()).toMatchObject({
      id: bookingId,
      status: 'confirmed',
    });
  }, 30000);
});
