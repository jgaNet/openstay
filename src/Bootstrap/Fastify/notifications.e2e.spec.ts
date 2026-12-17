import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { createApplication } from './createApplication';

/**
 * Every new booking and every new request owes its host one notice, sent to the outside service at NOTIFY_URL, which
 * refuses the first offer it is made and accepts the rest. The notice is offered again until it is accepted, under the
 * same id, and never after: that is what the host hears of a stay, once (docs/adr/0012-a-booking-owes-its-host-one-notice-sent-until-accepted.md).
 */

type Offer = { id: string; kind: string; hostId: string; bookingId: string; answered: number };

/** The outside service, as a stand-in on this machine: it answers 503 to the first offer of each notice and 202 after. */
const offers: Offer[] = [];
const refused = new Set<string>();
let service: Server;
let notifyUrl: string;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  service = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      const notice = JSON.parse(body) as Omit<Offer, 'answered'>;
      const answered = refused.has(notice.bookingId) ? 202 : 503;
      refused.add(notice.bookingId);
      offers.push({ ...notice, answered });
      response.writeHead(answered).end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;

  app = await createApplication({ notifyUrl });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
  await new Promise(resolve => service.close(resolve));
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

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
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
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
  cancellationPolicy: 'flexible',
};

async function listing(token: string, mode?: 'instant' | 'request'): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode) await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

const quote = async (token: string, listingId: string, checkIn: string, checkOut: string) =>
  (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;

const book = async (token: string, listingId: string, checkIn: string, checkOut: string) =>
  command('POST', '/bookings', { quoteId: await quote(token, listingId, checkIn, checkOut) }, token);

/** Waits until the service has answered a notice about the booking with `answered`. */
async function untilOffered(bookingId: string, answered: number): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (offers.some(offer => offer.bookingId === bookingId && offer.answered === answered)) return;
    await sleep(25);
  }
  throw new Error(`The notice about ${bookingId} was never answered ${answered}`);
}

const untilAccepted = (bookingId: string) => untilOffered(bookingId, 202);

describe('Notifying the host', () => {
  it('tells the host of a confirmed booking once: refused first, then accepted, under one id', async () => {
    const host = await account('host-notify-1@example.com', ['host']);
    const traveller = await account('traveller-notify-1@example.com', ['traveller']);
    const id = await listing(host);

    const booked = await book(traveller, id, '2027-05-02', '2027-05-05');
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id;

    await untilAccepted(bookingId);
    // Nothing is sent again once the service has accepted it.
    await sleep(2500);

    const mine = offers.filter(offer => offer.bookingId === bookingId);
    expect(mine.map(offer => offer.answered)).toEqual([503, 202]);
    expect(mine[0].id).toEqual(mine[1].id);
    expect(mine[0]).toEqual({
      id: expect.any(String),
      kind: 'booking-confirmed',
      hostId: expect.any(String),
      bookingId,
      lang: 'en',
      // A stay booked at once awaits its payment: the host is told how long the traveller has (ADR 163), its dates and its
      // deadline, in the listing's time zone (ADR 165).
      awaitingPayment: true,
      checkIn: expect.any(String),
      checkOut: expect.any(String),
      dueBy: expect.any(String),
      timeZone: expect.any(String),
      payWithinMinutes: 60,
      answered: 503,
    });
  }, 20_000);

  it('tells the host of a request once, tells them nothing when it is accepted, and tells its traveller (ADR 120)', async () => {
    const host = await account('host-notify-2@example.com', ['host']);
    const traveller = await account('traveller-notify-2@example.com', ['traveller']);
    const id = await listing(host, 'request');

    const requested = await book(traveller, id, '2027-06-02', '2027-06-05');
    expect(requested.status).toBe('SUCCESS');
    const bookingId = requested.result!.id;

    await untilAccepted(bookingId);
    await command('POST', `/bookings/${bookingId}/accept`, undefined, host);
    await sleep(2500);

    const mine = offers.filter(offer => offer.bookingId === bookingId);
    const toHost = mine.filter(offer => offer.kind !== 'booking-accepted');
    expect(toHost.map(offer => offer.kind)).toEqual(['booking-requested', 'booking-requested']);
    expect(toHost.map(offer => offer.answered)).toEqual([503, 202]);
    expect(mine.some(offer => offer.kind === 'booking-accepted')).toBe(true);
  }, 20_000);

  it('still owes the notice after the server is killed and started again on the same database, and accepts it under its id', async () => {
    const databaseUrl = await createEphemeralUrl();
    {
      const before = await createApplication({ notifyUrl, databaseUrl });
      await before.start(0);
      api = `${before.address}/${before.apiPrefix}`;
      const host = await account('host-notify-3@example.com', ['host']);
      const traveller = await account('traveller-notify-3@example.com', ['traveller']);
      const id = await listing(host);
      const bookingId = (await book(traveller, id, '2027-07-02', '2027-07-05')).result!.id;

      // The server stops right after the service refused the notice, before any retry is made.
      await untilOffered(bookingId, 503);
      await before.stop();

      const after = await createApplication({ notifyUrl, databaseUrl });
      await after.start(0);
      await untilAccepted(bookingId);
      await after.stop();

      const mine = offers.filter(offer => offer.bookingId === bookingId);
      expect(mine.map(offer => offer.answered)).toEqual([503, 202]);
      expect(new Set(mine.map(offer => offer.id)).size).toBe(1);
    }
  }, 30_000);
});
