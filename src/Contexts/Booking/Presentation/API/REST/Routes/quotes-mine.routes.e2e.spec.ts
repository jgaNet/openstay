import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A traveller's quotes over HTTP: the caller's own, the most recently given first, each with whether it is still valid
 * (not past its validUntil, booked or not). Nobody signed in is a 401; a stranger sees only their own quotes (ADR 28).
 */
type Settled = { status: string; result?: { id: string } };
type MyQuote = {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
};

const TTL_SECONDS = 2;
const savedTtl = process.env.QUOTE_TTL_SECONDS;

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  // A short validity, so that a quote can be seen to stop being valid within the test.
  process.env.QUOTE_TTL_SECONDS = String(TTL_SECONDS);
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  if (savedTtl === undefined) delete process.env.QUOTE_TTL_SECONDS;
  else process.env.QUOTE_TTL_SECONDS = savedTtl;
});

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

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string): Promise<string> {
  const id = (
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
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  await command('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, token);
  return id;
}

async function quote(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  return (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
}

const mine = async (token?: string) => {
  const response = await request('GET', '/quotes/mine', undefined, token);
  return { status: response.status, body: (await response.json()) as MyQuote[] | { message: string } };
};

describe("A traveller's quotes", () => {
  it('lists the quotes the caller was given, the most recently given first, each valid, booked or not', async () => {
    const host = await account('quotes-mine-host@example.com', ['host']);
    const traveller = await account('quotes-mine-traveller@example.com', ['traveller']);
    const id = await listing(host.token);
    const first = await quote(traveller.token, id, '2027-04-02', '2027-04-05');
    const second = await quote(traveller.token, id, '2027-04-10', '2027-04-12');
    await command('POST', '/bookings', { quoteId: first }, traveller.token);

    const { status, body } = await mine(traveller.token);
    expect(status).toBe(200);
    const quotes = body as MyQuote[];
    expect(quotes.map(q => q.id)).toEqual([second, first]);
    expect(quotes[0]).toMatchObject({
      listingId: id,
      checkIn: '2027-04-10',
      checkOut: '2027-04-12',
      guests: 2,
      valid: true,
    });
    expect(quotes[1]).toMatchObject({ checkIn: '2027-04-02', checkOut: '2027-04-05', valid: true });
    expect(quotes[1].total).toBeGreaterThan(0);
    expect(quotes[1]).not.toHaveProperty('lines');
  });

  it('turns a quote invalid once its validUntil is past, without anything being done to it', async () => {
    const host = await account('quotes-mine-expiry-host@example.com', ['host']);
    const traveller = await account('quotes-mine-expiry-traveller@example.com', ['traveller']);
    const id = await listing(host.token);
    await quote(traveller.token, id, '2027-05-02', '2027-05-05');

    expect(((await mine(traveller.token)).body as MyQuote[])[0].valid).toBe(true);

    await new Promise(resolve => setTimeout(resolve, (TTL_SECONDS + 1) * 1000));

    const [expired] = (await mine(traveller.token)).body as MyQuote[];
    expect(expired.valid).toBe(false);
    expect(Date.parse(expired.validUntil)).toBeLessThan(Date.now());
  });

  it('is only the caller’s own: a stranger has none of them, and a signed-out caller is a 401', async () => {
    const host = await account('quotes-mine-private-host@example.com', ['host']);
    const traveller = await account('quotes-mine-private-traveller@example.com', ['traveller']);
    const stranger = await account('quotes-mine-private-stranger@example.com', ['traveller']);
    const id = await listing(host.token);
    await quote(traveller.token, id, '2027-06-02', '2027-06-05');

    expect((await mine(stranger.token)).body).toEqual([]);
    expect((await mine()).status).toBe(401);
  });
});
