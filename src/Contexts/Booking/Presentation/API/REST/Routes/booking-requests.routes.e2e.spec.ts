import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A request to book, over HTTP: a listing in request mode makes a booking a request that holds its nights; the host
 * accepts it (confirmed) or declines it (its nights are free again); only the host decides; a request nobody decides
 * reads as expired once its time has passed, and its nights are free from that moment; the mode changes without
 * changing a request made. The sweep that records the expiry is proved by its own unit test.
 */
type Settled = { status: string; result?: { id: string } };

/** The calls of one application, as a traveller or a host sends them. */
function harness(app: FastifyApplication) {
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

  const read = async (path: string, token?: string) => {
    const response = await request('GET', path, undefined, token);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  const listingBody = {
    title: 'A place',
    city: 'Lisbon',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 2000,
    cancellationPolicy: 'flexible',
  };

  async function listing(token: string, mode?: 'instant' | 'request'): Promise<string> {
    const id = (await command('POST', '/listings', listingBody, token)).result!.id;
    await command('POST', `/listings/${id}/publish`, undefined, token);
    if (mode) await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
    return id;
  }

  const quote = async (token: string, listingId: string, checkIn = '2027-04-02', checkOut = '2027-04-05') =>
    (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;

  const book = (token: string, quoteId: string) => command('POST', '/bookings', { quoteId }, token);

  return { request, command, account, read, listing, quote, book };
}

describe('A request to book', () => {
  let app: FastifyApplication;
  let h: ReturnType<typeof harness>;
  beforeAll(async () => {
    app = await createApplication();
    await app.start(0);
    h = harness(app);
  });
  afterAll(() => app.stop());

  it('is made as a request at a listing in request mode, holds its nights, and is confirmed when its host accepts it', async () => {
    const host = await h.account('host-req-1@example.com', ['host']);
    const first = await h.account('traveller-req-1@example.com', ['traveller']);
    const second = await h.account('traveller-req-2@example.com', ['traveller']);
    const id = await h.listing(host, 'request');

    expect((await h.read(`/listings/${id}`, host)).body).toMatchObject({ bookingMode: 'request' });

    const booked = await h.book(first, await h.quote(first, id));
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id;

    const waiting = await h.read(`/bookings/${bookingId}`, first);
    expect(waiting.body).toMatchObject({ status: 'requested' });
    expect(typeof waiting.body.expiresAt).toBe('string');

    // Nobody else books or quotes the nights it holds.
    const taken = await h.command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-04-02', checkOut: '2027-04-05', guests: 2 },
      second,
    );
    expect(taken.status).not.toBe('SUCCESS');

    // Only the host decides.
    expect((await h.command('POST', `/bookings/${bookingId}/accept`, undefined, second)).status).not.toBe('SUCCESS');
    expect((await h.command('POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe('SUCCESS');

    const confirmed = await h.read(`/bookings/${bookingId}`, first);
    expect(confirmed.body).toMatchObject({ status: 'confirmed' });
    expect(confirmed.body).not.toHaveProperty('expiresAt');
  });

  it('is declined by its host, and its nights are free again for the next traveller', async () => {
    const host = await h.account('host-req-2@example.com', ['host']);
    const first = await h.account('traveller-req-3@example.com', ['traveller']);
    const second = await h.account('traveller-req-4@example.com', ['traveller']);
    const id = await h.listing(host, 'request');

    const bookingId = (await h.book(first, await h.quote(first, id, '2027-05-02', '2027-05-05'))).result!.id;
    expect((await h.command('POST', `/bookings/${bookingId}/decline`, undefined, second)).status).not.toBe('SUCCESS');
    expect((await h.command('POST', `/bookings/${bookingId}/decline`, undefined, host)).status).toBe('SUCCESS');
    expect((await h.read(`/bookings/${bookingId}`, first)).body).toMatchObject({ status: 'declined' });

    const next = await h.book(second, await h.quote(second, id, '2027-05-02', '2027-05-05'));
    expect(next.status).toBe('SUCCESS');
    expect((await h.read(`/bookings/${next.result!.id}`, second)).body).toMatchObject({ status: 'requested' });
  });

  it('is still a request once the listing takes instant bookings again, and a new booking there is confirmed at once', async () => {
    const host = await h.account('host-req-3@example.com', ['host']);
    const traveller = await h.account('traveller-req-5@example.com', ['traveller']);
    const id = await h.listing(host, 'request');

    const waiting = (await h.book(traveller, await h.quote(traveller, id, '2027-06-02', '2027-06-04'))).result!.id;
    expect((await h.command('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host)).status).toBe('SUCCESS');
    expect((await h.read(`/listings/${id}`, host)).body).toMatchObject({ bookingMode: 'instant' });
    expect((await h.read(`/bookings/${waiting}`, traveller)).body).toMatchObject({ status: 'requested' });

    const instant = (await h.book(traveller, await h.quote(traveller, id, '2027-06-10', '2027-06-12'))).result!.id;
    expect((await h.read(`/bookings/${instant}`, traveller)).body).toMatchObject({ status: 'confirmed' });
  });

  it('refuses a mode the listing does not hold', async () => {
    const host = await h.account('host-req-4@example.com', ['host']);
    const id = await h.listing(host);
    expect((await h.command('PUT', `/listings/${id}/booking-mode`, { mode: 'whenever' }, host)).status).not.toBe(
      'SUCCESS',
    );
    expect((await h.read(`/listings/${id}`, host)).body).toMatchObject({ bookingMode: 'instant' });
  });
});

describe('A request nobody decides', () => {
  let app: FastifyApplication;
  let h: ReturnType<typeof harness>;
  beforeAll(async () => {
    app = await createApplication({ requestTtlSeconds: 1 });
    await app.start(0);
    h = harness(app);
  });
  afterAll(() => app.stop());

  it('reads as expired once its time has passed, frees its nights, and cannot be accepted', async () => {
    const host = await h.account('host-exp-1@example.com', ['host']);
    const first = await h.account('traveller-exp-1@example.com', ['traveller']);
    const second = await h.account('traveller-exp-2@example.com', ['traveller']);
    const id = await h.listing(host, 'request');

    const bookingId = (await h.book(first, await h.quote(first, id))).result!.id;
    expect((await h.read(`/bookings/${bookingId}`, first)).body).toMatchObject({ status: 'requested' });

    await new Promise(resolve => setTimeout(resolve, 1200));

    const expired = await h.read(`/bookings/${bookingId}`, first);
    expect(expired.body).toMatchObject({ status: 'expired' });
    expect(expired.body).not.toHaveProperty('expiresAt');
    expect((await h.command('POST', `/bookings/${bookingId}/accept`, undefined, host)).status).not.toBe('SUCCESS');

    expect((await h.book(second, await h.quote(second, id))).status).toBe('SUCCESS');
  });
});

describe('An accepted request', () => {
  let app: FastifyApplication;
  let h: ReturnType<typeof harness>;
  beforeAll(async () => {
    app = await createApplication({ paymentTtlSeconds: 60, acceptedPaymentTtlSeconds: 86400 });
    await app.start(0);
    h = harness(app);
  });
  afterAll(() => app.stop());

  it('owes its payment within the time an accepted request is given, an instant booking within its own (ADR 120)', async () => {
    const host = await h.account('host-due-1@example.com', ['host']);
    const traveller = await h.account('traveller-due-1@example.com', ['traveller']);
    const id = await h.listing(host, 'request');

    const bookingId = (await h.book(traveller, await h.quote(traveller, id))).result!.id;
    expect((await h.command('POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe('SUCCESS');
    const accepted = (await h.read(`/bookings/${bookingId}`, traveller)).body as { payment: { dueBy: string } };
    const history = (await h
      .request('GET', `/bookings/${bookingId}/history`, undefined, traveller)
      .then(r => r.json())) as { status: string; at: string }[];
    const acceptedAt = Date.parse(history.at(-1)!.at);
    expect(Date.parse(accepted.payment.dueBy) - acceptedAt).toBe(86400 * 1000);

    const instant = await h.listing(host, 'instant');
    const bookedId = (await h.book(traveller, await h.quote(traveller, instant))).result!.id;
    const booked = (await h.read(`/bookings/${bookedId}`, traveller)).body as { payment: { dueBy: string } };
    const bookedHistory = (await h
      .request('GET', `/bookings/${bookedId}/history`, undefined, traveller)
      .then(r => r.json())) as { status: string; at: string }[];
    expect(Date.parse(booked.payment.dueBy) - Date.parse(bookedHistory.at(-1)!.at)).toBe(60 * 1000);
  });
});
