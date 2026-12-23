import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from './createApplication';

/**
 * Notice preferences (request 75): a signed-in account reads and changes which of its notices are sent. A kind it has turned off is
 * not sent when it arises; the kinds about payments and security are always on.
 */

/** The outside service, as a stand-in on this machine: it accepts every notice it is offered, and remembers which were offered. */
const offered: { bookingId: string; kind: string; hostId: string }[] = [];
let service: Server;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  service = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      offered.push(JSON.parse(body));
      response.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  const notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;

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

async function listing(token: string): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const book = async (token: string, listingId: string, checkIn: string, checkOut: string) => {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  return command('POST', '/bookings', { quoteId }, token);
};

const ALL_ON = {
  'booking-confirmed': true,
  'booking-requested': true,
  message: true,
  'booking-withdrawn': true,
  'booking-cancelled': true,
  'email-verification': true,
};

describe('Notice preferences (request 75)', () => {
  it('answers every kind on for an account that has changed none', async () => {
    const token = await account('prefs-default@example.com', ['traveller']);

    const read = await request('GET', '/accounts/me/notices', undefined, token);

    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(ALL_ON);
  });

  it('changes the kinds it names, and leaves the others as they were', async () => {
    const token = await account('prefs-change@example.com', ['traveller']);

    const changed = await request('PUT', '/accounts/me/notices', { message: false }, token);
    expect(changed.status).toBe(200);

    const read = await request('GET', '/accounts/me/notices', undefined, token);
    expect(await read.json()).toEqual({ ...ALL_ON, message: false });

    await request('PUT', '/accounts/me/notices', { message: true }, token);
    expect(await (await request('GET', '/accounts/me/notices', undefined, token)).json()).toEqual(ALL_ON);
  });

  it('refuses to turn off a kind about payments or security, and changes nothing, not even the other kinds it named', async () => {
    const token = await account('prefs-refused@example.com', ['traveller']);

    const refused = await request('PUT', '/accounts/me/notices', { message: false, 'booking-cancelled': false }, token);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(await refused.json()).toMatchObject({ error: 'NoticeKindAlwaysOn' });

    expect(await (await request('GET', '/accounts/me/notices', undefined, token)).json()).toEqual(ALL_ON);
  });

  it('refuses a kind that does not exist, and a value that is not a boolean, and changes nothing', async () => {
    const token = await account('prefs-invalid@example.com', ['traveller']);

    const unknown = await request('PUT', '/accounts/me/notices', { sms: false, message: false }, token);
    expect(unknown.status).toBeGreaterThanOrEqual(400);
    expect(await unknown.json()).toMatchObject({ error: 'UnknownNoticeKind' });

    const notBoolean = await request('PUT', '/accounts/me/notices', { message: 'no' }, token);
    expect(notBoolean.status).toBe(400);

    expect(await (await request('GET', '/accounts/me/notices', undefined, token)).json()).toEqual(ALL_ON);
  });

  it('answers a caller who is not signed in with 401', async () => {
    const changed = await request('PUT', '/accounts/me/notices', { message: false });
    expect(changed.status).toBe(401);

    const read = await request('GET', '/accounts/me/notices');
    expect(read.status).toBe(401);
  });

  it('sends no notice of a kind the host has turned off, and still sends one to a host who has not', async () => {
    const quietHost = await account('prefs-quiet-host@example.com', ['host']);
    const busyHost = await account('prefs-busy-host@example.com', ['host']);
    const traveller = await account('prefs-traveller@example.com', ['traveller']);
    await request('PUT', '/accounts/me/notices', { 'booking-confirmed': false }, quietHost);

    const quietListing = await listing(quietHost);
    const busyListing = await listing(busyHost);
    const quietBooking = (await book(traveller, quietListing, '2027-06-02', '2027-06-05')).result!.id;
    const busyBooking = (await book(traveller, busyListing, '2027-06-10', '2027-06-13')).result!.id;

    for (let attempt = 0; attempt < 400; attempt++) {
      if (offered.some(notice => notice.bookingId === busyBooking)) break;
      await sleep(25);
    }
    // Delivery runs once a second: a little longer, to be sure no notice of the quiet host is on its way.
    await sleep(2500);

    expect(offered.some(notice => notice.bookingId === busyBooking)).toBe(true);
    expect(offered.some(notice => notice.bookingId === quietBooking)).toBe(false);
  }, 20_000);
});
