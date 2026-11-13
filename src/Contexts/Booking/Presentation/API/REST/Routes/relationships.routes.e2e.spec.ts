import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The links Booking reads from other contexts, over HTTP. Each test makes a thing in the other context through the API, keeps the
 * id that very request answered, and then reads Booking through the API and finds the thing by that same id.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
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

type Settled = { status: string; error?: string; result?: { id: string } };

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

/** Signs an account up, and returns the id it was made with (as its own profile answers it) and a token to act with. */
async function account(email: string, roles: string[]): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  const signedUp = await settled(((await accepted.json()) as { operationId: string }).operationId);
  expect(signedUp.status).toBe('SUCCESS');
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { id: me.id, token };
}

const read = async (path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

describe('Accounts → Booking', () => {
  it('reads a booking under the traveller and the host the sign-ups answered, by the booking id the booking answered', async () => {
    const host = await account('rel-accounts-booking-host@example.com', ['host']);
    const traveller = await account('rel-accounts-booking-traveller@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Lille',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'moderate',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-05-02', checkOut: '2027-05-04', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const booked = await command('POST', '/bookings', { quoteId }, traveller.token);
    expect(booked.status).toBe('SUCCESS');

    expect(await read(`/bookings/${booked.result!.id}`, traveller.token)).toMatchObject({
      status: 200,
      body: { id: booked.result!.id, travellerId: traveller.id, hostId: host.id },
    });
  });
});

describe('Listings → Booking', () => {
  it('books a stay at the listing the listing request answered, and reads it under that listing id', async () => {
    const host = await account('rel-listings-booking-host@example.com', ['host']);
    const traveller = await account('rel-listings-booking-traveller@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'Another place',
          city: 'Namur',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'moderate',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-06-02', checkOut: '2027-06-04', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const booked = await command('POST', '/bookings', { quoteId }, traveller.token);
    expect(booked.status).toBe('SUCCESS');

    expect(await read(`/bookings/${booked.result!.id}`, traveller.token)).toMatchObject({
      body: { listingId },
    });
    expect(await read(`/listings/${listingId}/nights-booked?year=2027`, host.token)).toMatchObject({
      status: 200,
      body: { year: 2027, nights: 2, cap: null },
    });
  });
});
