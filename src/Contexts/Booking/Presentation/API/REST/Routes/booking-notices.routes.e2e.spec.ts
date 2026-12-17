import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Booking → Notifications, over HTTP (request 66): a stay the platform cancels because its host was suspended is told to its
 * traveller, through the outside service at NOTIFY_URL, by the booking id Booking answered. A cancellation a party made is not a
 * platform cancellation, and tells nobody through this path.
 */
type Offer = { id: string; kind: string; accountId: string; bookingId?: string };

/** The outside service, as a stand-in on this machine: it accepts every notice it is offered, and keeps what it was offered. */
const offers: Offer[] = [];
const ADMIN = 'booking-notices-admin@example.com';
let service: Server;
let notifyUrl: string;
let app: FastifyApplication;
let api: string;
let adminToken: string;

beforeAll(async () => {
  service = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      offers.push(JSON.parse(body) as Offer);
      response.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;

  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    notifyUrl,
    adminEmails: ADMIN,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  adminToken = (await account(ADMIN, ['host'])).token;
});

afterAll(async () => {
  await app.stop();
  await new Promise(resolve => service.close(resolve));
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

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const id = ((await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string }).id;
  return { token, id };
}

/** The notices offered for a booking, polled until one of the kind is there: the cancellation reaches Notifications after the command answers. */
async function untilOffered(bookingId: string, kind: string): Promise<Offer | undefined> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const found = offers.find(offer => offer.bookingId === bookingId && offer.kind === kind);
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return undefined;
}

describe('Booking → Notifications', () => {
  it('tells the traveller of a stay the platform cancelled, by the booking id Booking answered, and not of their own cancellation', async () => {
    const host = await account('booking-notices-host@example.com', ['host']);
    const traveller = await account('booking-notices-traveller@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
          currency: 'EUR',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    // Check-in in 2027: after today on any day these tests run on, so the stay is one to come.
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-05-02', checkOut: '2027-05-05', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;
    // A stay the traveller cancels themself is not told to them (its host is told: the cancellation-notices storm).
    const otherQuoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-06-02', checkOut: '2027-06-05', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const cancelledByTraveller = (await command('POST', '/bookings', { quoteId: otherQuoteId }, traveller.token))
      .result!.id;
    expect((await command('POST', `/bookings/${cancelledByTraveller}/cancel`, undefined, traveller.token)).status).toBe(
      'SUCCESS',
    );

    expect(
      (await command('POST', `/admin/accounts/${host.id}/suspend`, { reason: 'Cheating travellers' }, adminToken))
        .status,
    ).toBe('SUCCESS');

    const notice = await untilOffered(bookingId, 'booking-cancelled');
    expect(notice).toEqual({
      id: expect.any(String),
      kind: 'booking-cancelled',
      accountId: traveller.id,
      bookingId,
      by: 'platform',
      checkIn: '2027-05-02',
      checkOut: '2027-05-05',
      lang: 'en',
    });
    expect(offers.filter(offer => offer.bookingId === bookingId && offer.kind === 'booking-cancelled')).toHaveLength(1);
    expect(
      offers.filter(offer => offer.bookingId === cancelledByTraveller && offer.kind === 'booking-cancelled'),
    ).toEqual([]);
  }, 20_000);

  it('tells the traveller of a stay in another country than France the same, the card fee list being empty (feature 90)', async () => {
    const host = await account('booking-notices-host-de@example.com', ['host']);
    const traveller = await account('booking-notices-traveller-de@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat in Berlin',
          city: 'Berlin',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
          country: 'DE',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-07-02', checkOut: '2027-07-05', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    // No country is on the list: the quote has no card fee line, and the booking is told as any other.
    const quote = (await (
      await fetch(`${api}/quotes/${quoteId}`, { headers: { authorization: `Bearer ${traveller.token}` } })
    ).json()) as {
      lines: { label: string }[];
    };
    expect(quote.lines.map(line => line.label)).not.toContain('cardFee');
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;

    expect(
      (await command('POST', `/admin/accounts/${host.id}/suspend`, { reason: 'Cheating travellers' }, adminToken))
        .status,
    ).toBe('SUCCESS');

    expect(await untilOffered(bookingId, 'booking-cancelled')).toMatchObject({ accountId: traveller.id, bookingId });
  }, 20_000);

  it('tells the host of a request made at their listing by the booking id the request answered, once (feature 97)', async () => {
    const host = await account('booking-notices-request-host@example.com', ['host']);
    const traveller = await account('booking-notices-request-traveller@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
          currency: 'EUR',
        },
        host.token,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
    expect((await command('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host.token)).status).toBe(
      'SUCCESS',
    );
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-09-02', checkOut: '2027-09-05', guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id;

    const notice = await untilOffered(bookingId, 'booking-requested');
    expect(notice).toMatchObject({ kind: 'booking-requested', bookingId });
    expect(offers.filter(offer => offer.bookingId === bookingId && offer.kind === 'booking-requested')).toHaveLength(1);
  }, 20_000);
});
