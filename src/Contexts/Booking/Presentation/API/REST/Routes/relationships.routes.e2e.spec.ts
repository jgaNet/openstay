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
  it('gives the calendar address of an organisation’s listing to its manager, the member the owner made, and not to its viewer', async () => {
    const owner = await account('rel-accounts-booking-calendar-owner@example.com', ['host']);
    const manager = await account('rel-accounts-booking-calendar-manager@example.com', ['traveller']);
    const viewer = await account('rel-accounts-booking-calendar-viewer@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Rio Alto' }, owner.token)).result!.id;
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Coimbra',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        owner.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'rel-accounts-booking-calendar-manager@example.com', role: 'manager' },
      owner.token,
    );
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'rel-accounts-booking-calendar-viewer@example.com', role: 'viewer' },
      owner.token,
    );

    expect(await read(`/listings/${listingId}/calendar-link`, manager.token)).toMatchObject({
      status: 200,
      body: { url: expect.stringMatching(/^http:\/\/[^/]+\/v1\/calendars\/[A-Za-z0-9]{32,}\.ics$/) },
    });
    expect((await read(`/listings/${listingId}/calendar-link`, viewer.token)).status).toBe(404);
  });

  it('lets the manager of an organisation’s listing link its outside calendars, and its viewer read them', async () => {
    const owner = await account('rel-accounts-booking-import-owner@example.com', ['host']);
    const manager = await account('rel-accounts-booking-import-manager@example.com', ['traveller']);
    const viewer = await account('rel-accounts-booking-import-viewer@example.com', ['traveller']);
    const organisationId = (await command('POST', '/organisations', { name: 'Rio Baixo' }, owner.token)).result!.id;
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Coimbra',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        owner.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
    for (const [email, role] of [
      ['rel-accounts-booking-import-manager@example.com', 'manager'],
      ['rel-accounts-booking-import-viewer@example.com', 'viewer'],
    ]) {
      await command('POST', `/organisations/${organisationId}/members`, { email, role }, owner.token);
    }

    const urls = ['https://outside.invalid/a.ics'];
    expect((await command('PUT', `/listings/${listingId}/imported-calendars`, { urls }, manager.token)).status).toBe(
      'SUCCESS',
    );
    expect((await command('PUT', `/listings/${listingId}/imported-calendars`, { urls }, viewer.token)).status).toBe(
      'ERROR',
    );
    expect(await read(`/listings/${listingId}/imported-calendars`, viewer.token)).toMatchObject({
      status: 200,
      body: [{ url: urls[0], lastAttemptAt: null, lastSyncAt: null }],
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

  it('reads and replaces the calendar address of the listing the listing request answered, under that id', async () => {
    const host = await account('rel-listings-booking-calendar-host@example.com', ['host']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'Another place',
          city: 'Braga',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;

    const before = (await read(`/listings/${listingId}/calendar-link`, host.token)).body.url as string;
    expect(before).toMatch(/^\/v1\/calendars\//);
    const rotated = await request('POST', `/listings/${listingId}/calendar-link/rotate`, undefined, host.token);
    expect(rotated.status).toBe(200);
    const after = ((await rotated.json()) as { url: string }).url;
    expect(after).not.toBe(before);
    expect((await fetch(`${app.address}${after}`)).status).toBe(200);
    expect((await fetch(`${app.address}${before}`)).status).toBe(404);
  });

  it('links and reads the outside calendars of the listing the listing request answered, under that id', async () => {
    const host = await account('rel-listings-booking-import-host@example.com', ['host']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'Another place',
          city: 'Braga',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id;

    const urls = ['https://outside.invalid/b.ics', 'https://outside.invalid/c.ics'];
    expect((await command('PUT', `/listings/${listingId}/imported-calendars`, { urls }, host.token)).status).toBe(
      'SUCCESS',
    );
    const list = await read(`/listings/${listingId}/imported-calendars`, host.token);
    expect(list.status).toBe(200);
    expect((list.body as unknown as { url: string }[]).map(each => each.url)).toEqual(urls);
  });
});

const listingBody = {
  title: 'A place',
  city: 'Porto',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
};

describe('Accounts → Booking', () => {
  it('answers the calendar conflicts of a listing to the host account the sign-up made, and not to another host (feature 97)', async () => {
    const host = await account('rel-accounts-booking-conflicts-host@example.com', ['host']);
    const other = await account('rel-accounts-booking-conflicts-other@example.com', ['host']);
    const listingId = (await command('POST', '/listings', listingBody, host.token)).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    const own = await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, host.token);
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual([]);
    expect((await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, other.token)).status).toBe(
      404,
    );
  });
});

describe('Listings → Booking', () => {
  it('reads a listing Listings published, under the id it answered, for its calendar and for the stays booked on it (feature 97)', async () => {
    const host = await account('rel-listings-booking-first-host@example.com', ['host']);
    const traveller = await account('rel-listings-booking-first-traveller@example.com', ['traveller']);
    const listingId = (await command('POST', '/listings', listingBody, host.token)).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    // Booking reads the published listing at once: its calendar conflicts answer to the host before any stay exists, and after
    // the host links an outside calendar too.
    const first = await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, host.token);
    expect(first.status).toBe(200);
    expect(
      (
        await command(
          'PUT',
          `/listings/${listingId}/imported-calendars`,
          { urls: ['https://calendar.invalid/a.ics'] },
          host.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect((await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, host.token)).status).toBe(200);

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-07-02', checkOut: '2027-07-04', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;
    expect(await read(`/bookings/${bookingId}`, traveller.token)).toMatchObject({
      status: 200,
      body: { id: bookingId, listingId },
    });
    const later = await request('GET', `/listings/${listingId}/calendar-conflicts`, undefined, host.token);
    expect(later.status).toBe(200);
  }, 30_000);
});

describe('Booking → Payments', () => {
  it('finds the payment of a booking by the booking id the booking answered, and leaves it declared when the stay is cancelled', async () => {
    const host = await account('rel-booking-payments-host@example.com', ['host']);
    const traveller = await account('rel-booking-payments-traveller@example.com', ['traveller']);
    const listingId = (await command('POST', '/listings', listingBody, host.token)).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-08-02', checkOut: '2027-08-04', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token)).status).toBe(
      'SUCCESS',
    );

    const declared = await read(`/bookings/${bookingId}`, traveller.token);
    expect(declared.body.payment).toMatchObject({ status: 'declared', verified: false, refunded: 0 });

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, host.token)).status).toBe('SUCCESS');
    await new Promise(resolve => setTimeout(resolve, 200));
    const cancelled = await read(`/bookings/${bookingId}`, traveller.token);
    expect(cancelled.body).toMatchObject({ id: bookingId, status: 'cancelled' });
    expect(cancelled.body.payment).toMatchObject({ status: 'declared', verified: false, refunded: 0 });
  }, 30_000);
});
