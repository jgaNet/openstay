import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A change of dates over HTTP: the traveller who made a confirmed booking moves it to other dates; the booking reads the
 * new dates, lines and total, its history records a `changed` step by the traveller, and the nights it no longer keeps
 * are free again. A new stay the listing cannot give, a booking that is not confirmed, and anyone but its traveller are
 * refused, and the booking stays as it was.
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

type Settled = { status: string; result?: { id: string } };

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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

const listingBody = {
  title: 'A place',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'moderate',
};

async function listing(token: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode === 'request') await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

const quote = async (token: string, listingId: string, checkIn: string, checkOut: string) =>
  (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;

const book = (token: string, quoteId: string) => command('POST', '/bookings', { quoteId }, token);

const bookStay = async (token: string, listingId: string, checkIn: string, checkOut: string) =>
  (await book(token, await quote(token, listingId, checkIn, checkOut))).result!.id;

const changeDates = (bookingId: string, checkIn: string, checkOut: string, token?: string) =>
  request('POST', `/bookings/${bookingId}/change-dates`, { checkIn, checkOut }, token);

const read = async (path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

describe("A change of a confirmed booking's dates", () => {
  it('moves the stay, prices the new one, frees the nights it no longer keeps, and records the change in its history', async () => {
    const host = await account('host-dates-1@example.com', ['host']);
    const traveller = await account('traveller-dates-1@example.com', ['traveller']);
    const another = await account('another-dates-1@example.com', ['traveller']);
    const id = await listing(host);
    // Three nights: 2027-05-02, 03 and 04.
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-05');
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({ total: 32000 });

    const accepted = await changeDates(bookingId, '2027-05-02', '2027-05-04', traveller);
    expect(accepted.status).toBe(202);
    expect(await settled(((await accepted.json()) as { operationId: string }).operationId, traveller)).toMatchObject({
      status: 'SUCCESS',
    });

    // Two nights now, priced at today's terms: the nights and the cleaning fee.
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({
      status: 'confirmed',
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
      total: 22000,
      cancellationPolicy: 'moderate',
    });

    const history = await read(`/bookings/${bookingId}/history`, traveller);
    expect(history.status).toBe(200);
    expect((history.body as unknown as { status: string; by: string }[]).at(-1)).toMatchObject({
      status: 'changed',
      by: expect.any(String),
    });

    // The night of 2027-05-04 is free again: another traveller may take it.
    expect(
      (await command('POST', '/bookings', { quoteId: await quote(another, id, '2027-05-04', '2027-05-05') }, another))
        .status,
    ).toBe('SUCCESS');
  });

  it('shows the nights of the new stay, each at its price, and the nights of the stay it moved from are kept with that stay', async () => {
    const host = await account('host-dates-nights@example.com', ['host']);
    const traveller = await account('traveller-dates-nights@example.com', ['traveller']);
    const id = await listing(host);
    // A season over 2027-05-03 alone: the day after that night is not included.
    expect(
      (
        await command(
          'POST',
          `/listings/${id}/seasonal-prices`,
          { from: '2027-05-03', to: '2027-05-04', nightlyPrice: 20000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    // Three nights: 2027-05-02 at 10 000, 2027-05-03 at 20 000, 2027-05-04 at 10 000.
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-05');
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({
      nightlyPrices: [
        { date: '2027-05-02', price: 10000 },
        { date: '2027-05-03', price: 20000 },
        { date: '2027-05-04', price: 10000 },
      ],
    });

    // Two nights now: the nights of the new stay, and their total with the cleaning fee.
    const accepted = await changeDates(bookingId, '2027-05-02', '2027-05-04', traveller);
    expect(accepted.status).toBe(202);
    expect(await settled(((await accepted.json()) as { operationId: string }).operationId, traveller)).toMatchObject({
      status: 'SUCCESS',
    });
    const moved = (await read(`/bookings/${bookingId}`, traveller)).body;
    expect(moved).toMatchObject({
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
      nightlyPrices: [
        { date: '2027-05-02', price: 10000 },
        { date: '2027-05-03', price: 20000 },
      ],
      total: 32000,
    });

    // Each version of the conditions keeps the nights it was under.
    const versions = (await read(`/bookings/${bookingId}/conditions`, traveller)).body as unknown as {
      nightlyPrices: { price: number }[];
    }[];
    expect(versions.map(version => version.nightlyPrices.length)).toEqual([3, 2]);
  });

  it('is refused when the new stay takes a night another booking holds, and the booking stays as it was', async () => {
    const host = await account('host-dates-2@example.com', ['host']);
    const traveller = await account('traveller-dates-2@example.com', ['traveller']);
    const another = await account('another-dates-2@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-04');
    await bookStay(another, id, '2027-05-10', '2027-05-12');

    const refused = await changeDates(bookingId, '2027-05-09', '2027-05-11', traveller);
    expect((await settled(((await refused.json()) as { operationId: string }).operationId, traveller)).status).not.toBe(
      'SUCCESS',
    );
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
      total: 22000,
    });
  });

  it('is refused for anyone but the traveller who made it, and for a request still waiting for its host', async () => {
    const host = await account('host-dates-3@example.com', ['host']);
    const traveller = await account('traveller-dates-3@example.com', ['traveller']);
    const stranger = await account('stranger-dates-3@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-04');

    expect(
      (
        await command(
          'POST',
          `/bookings/${bookingId}/change-dates`,
          { checkIn: '2027-05-03', checkOut: '2027-05-05' },
          host,
        )
      ).status,
    ).not.toBe('SUCCESS');
    expect(
      (
        await command(
          'POST',
          `/bookings/${bookingId}/change-dates`,
          { checkIn: '2027-05-03', checkOut: '2027-05-05' },
          stranger,
        )
      ).status,
    ).not.toBe('SUCCESS');
    expect((await read(`/bookings/${bookingId}`, traveller)).body).toMatchObject({
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
    });

    const waiting = await listing(host, 'request');
    const requestId = await bookStay(traveller, waiting, '2027-05-02', '2027-05-04');
    expect(
      (
        await command(
          'POST',
          `/bookings/${requestId}/change-dates`,
          { checkIn: '2027-05-03', checkOut: '2027-05-05' },
          traveller,
        )
      ).status,
    ).not.toBe('SUCCESS');
    expect((await read(`/bookings/${requestId}`, traveller)).body).toMatchObject({ status: 'requested' });
  });

  it('is a 400 when a date is missing, and a 401 without a caller', async () => {
    const host = await account('host-dates-4@example.com', ['host']);
    const traveller = await account('traveller-dates-4@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-04');

    expect(
      (await request('POST', `/bookings/${bookingId}/change-dates`, { checkIn: '2027-05-03' }, traveller)).status,
    ).toBe(400);
    expect((await changeDates(bookingId, '2027-05-03', '2027-05-05')).status).toBe(401);
  });
});
