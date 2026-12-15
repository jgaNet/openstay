import { createHmac, randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Free hosting over HTTP (the free-hosting storm): a host drafts a listing with no price and makes it free, with the longest stay it
 * takes; it is on request, priced by nobody, published with no price; a search finds it, and only it when asked for the free ones; a
 * stay costs nothing, is no longer than its host takes one, and is asked for with an introduction the host reads; once accepted it owes
 * nothing; a host who asks for money anyway is reported for it. A free stay is asked for once the traveller's card is verified at the
 * provider, never charged: here a fake of the provider opens the page, and its signed webhook says the card is verified.
 */
const PROVIDER_KEY = 'sk_test_free_hosting';
const WEBHOOK_SECRET = 'whsec_test_free_hosting';
type Settled = { status: string; result?: { id: string }; error?: string };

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

  /** A webhook of the provider, signed as the provider signs it (request 26). */
  async function webhook(type: string, data: Record<string, unknown>): Promise<number> {
    const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
    const response = await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
      body: raw,
    });
    return response.status;
  }

  return { request, command, account, read, webhook };
}

/** The provider's card checks: a page per idempotency key, and the path each was asked to send the traveller back to. */
let provider: Server;
let providerUrl: string;
const cardChecks: { idempotencyKey?: string; reference: string; returnPath: string }[] = [];
beforeAll(async () => {
  provider = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}` || request.url !== '/card-checks') {
        response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not here"}');
        return;
      }
      const { reference, returnPath } = JSON.parse(raw) as { reference: string; returnPath: string };
      cardChecks.push({
        idempotencyKey: request.headers['idempotency-key'] as string | undefined,
        reference,
        returnPath,
      });
      const id = `cs_setup_${cardChecks.length}`;
      response
        .writeHead(201, { 'content-type': 'application/json' })
        .end(JSON.stringify({ id, status: 'open', checkUrl: `https://provider.test/setup/${id}` }));
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

describe('Free hosting', () => {
  let app: FastifyApplication;
  let h: ReturnType<typeof harness>;
  beforeAll(async () => {
    app = await createApplication({
      paymentProviderUrl: providerUrl,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: WEBHOOK_SECRET,
    });
    await app.start(0);
    h = harness(app);
  });
  afterAll(() => app.stop());

  it('is a listing with no price, on request, priced by nobody, found by the free filter, and stayed at for nothing', async () => {
    const host = await h.account('host-free-1@example.com', ['host']);
    const traveller = await h.account('traveller-free-1@example.com', ['traveller']);
    const city = 'Porto Livre';

    // Drafted with no price: a listing let for a price is not published without one.
    const drafted = await h.command(
      'POST',
      '/listings',
      { title: 'A sofa by the river', city, capacity: 1, cleaningFee: 0, cancellationPolicy: 'flexible' },
      host,
    );
    expect(drafted.status).toBe('SUCCESS');
    const id = drafted.result!.id;
    expect(await h.command('POST', `/listings/${id}/publish`, undefined, host)).toMatchObject({
      status: 'ERROR',
      error: 'NightlyPriceMissing',
    });

    // Made free, with the longest stay it takes: 1 to 14 nights, 3 when none is said.
    expect(await h.command('PUT', `/listings/${id}/free-hosting`, { free: true, maxNights: 20 }, host)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidFreeStayLength',
    });
    // Its host asks each traveller for a card verified at the provider, never charged.
    expect(
      (await h.command('PUT', `/listings/${id}/free-hosting`, { free: true, cardRequired: true }, host)).status,
    ).toBe('SUCCESS');
    expect((await h.read(`/listings/${id}`, host)).body).toMatchObject({
      free: true,
      freeMaxNights: 3,
      freeCardRequired: true,
      nightlyPrice: null,
      bookingMode: 'request',
    });

    // On request, and priced by nobody.
    expect(await h.command('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'FreeListingIsOnRequest',
    });
    expect(
      await h.command('PUT', `/listings/${id}/extra-guests`, { fromGuests: 1, perGuestPerNight: 1500 }, host),
    ).toMatchObject({ status: 'ERROR', error: 'ListingIsFree' });
    expect(
      await h.command('POST', `/listings/${id}/codes`, { code: 'WELCOME10', percent: 10, uses: 5 }, host),
    ).toMatchObject({ status: 'ERROR', error: 'ListingIsFree' });
    expect(await h.command('PUT', `/listings/${id}/free-hosting`, { free: false }, host)).toMatchObject({
      status: 'ERROR',
      error: 'NightlyPriceMissing',
    });

    expect((await h.command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');

    // Found by the search, as free, and alone when the search asks for the free ones.
    const found = await h.read(`/listings?city=${encodeURIComponent(city)}&free=true`);
    expect(found.status).toBe(200);
    expect(found.body).toEqual([expect.objectContaining({ id, free: true, freeMaxNights: 3, nightlyPrice: 0 })]);
    expect((await h.read(`/listings?city=${encodeURIComponent(city)}&free=maybe`)).status).toBe(400);

    // A stay is no longer than its host takes one, and costs nothing.
    expect(
      await h.command(
        'POST',
        '/quotes',
        { listingId: id, checkIn: '2027-06-01', checkOut: '2027-06-05', guests: 1 },
        traveller,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'FreeStayTooLong' });
    const quoted = await h.command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-06-01', checkOut: '2027-06-04', guests: 1 },
      traveller,
    );
    expect(quoted.status).toBe('SUCCESS');
    const quoteId = quoted.result!.id;
    expect((await h.read(`/quotes/${quoteId}`, traveller)).body).toMatchObject({ total: 0 });

    // Asked for with an introduction, which its host reads.
    expect(await h.command('POST', '/bookings', { quoteId }, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'IntroductionMissing',
    });
    const asked = { quoteId, introduction: 'Hello! I walk the coast and would love a sofa for three nights.' };

    // Asked for once the traveller's card is verified at the provider, never charged, as its host asks.
    expect(await h.command('POST', '/bookings', asked, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'CardNotVerified',
    });
    expect((await h.request('POST', '/travellers/me/card-check', {})).status).toBe(401);
    expect((await h.read('/travellers/me/card-check', traveller)).status).toBe(404);
    const check = await h.command('POST', '/travellers/me/card-check', { returnTo: `/listing/?id=${id}` }, traveller);
    expect(check).toMatchObject({
      status: 'SUCCESS',
      result: { status: 'started', checkUrl: 'https://provider.test/setup/cs_setup_1', verifiedAt: null },
    });
    expect(cardChecks).toHaveLength(1);
    expect(cardChecks[0].returnPath).toBe(`/listing/?id=${id}`);
    expect(cardChecks[0].reference).toMatch(/^card-check:/);
    // Asked again while under way, it is the same page, and the provider is not asked twice.
    expect((await h.command('POST', '/travellers/me/card-check', {}, traveller)).result).toMatchObject({
      checkUrl: 'https://provider.test/setup/cs_setup_1',
    });
    expect(cardChecks).toHaveLength(1);
    expect(await h.webhook('card.verified', { id: 'cs_setup_1', reference: cardChecks[0].reference })).toBe(200);
    expect((await h.read('/travellers/me/card-check', traveller)).body).toMatchObject({
      status: 'verified',
      checkUrl: null,
    });

    const booked = await h.command('POST', '/bookings', asked, traveller);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id;
    expect((await h.read(`/bookings/${bookingId}`, host)).body).toMatchObject({
      status: 'requested',
      introduction: 'Hello! I walk the coast and would love a sofa for three nights.',
      total: 0,
    });

    // Accepted: confirmed, owing nothing.
    expect((await h.command('POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe('SUCCESS');
    const confirmed = await h.read(`/bookings/${bookingId}`, traveller);
    expect(confirmed.body).toMatchObject({ status: 'confirmed', total: 0 });
    expect(confirmed.body.payment ?? null).toBeNull();

    // A host who asks for money anyway is reported for it.
    const reported = await h.request('POST', `/listings/${id}/report`, { reason: 'asked-for-money' }, traveller);
    expect(reported.status).toBe(201);
  });
});
