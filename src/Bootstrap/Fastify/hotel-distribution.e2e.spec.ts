import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Distribution, Hotels and Booking with Channex (ADR 151, the hotel-distribution storm), against a stand-in for Channex's Open Channel
 * API: what Channex pushes to the webhook closes a unit, which no traveller may then hold; a booking of the other unit is told to Channex
 * as a reservation, prepaid through Akoste. A Channex that does not answer makes the telling fail: the connection's activity shows it as
 * not told, and a second server started on the same database relays it again from the outbox, and it is told.
 */
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const WEBHOOK_KEY = 'channex-pushes-with-this-key';
const API_KEY = 'akoste-tells-with-this-key';

/** Every booking the stand-in was sent, with the key it was sent with; it refuses the next `failing` ones with 503. */
const received: { path: string; key: string | undefined; booking: Record<string, unknown> }[] = [];
let failing = 0;
let channexServer: Server;
let channexUrl: string;

let databaseUrl: string;
let app: FastifyApplication | null = null;
let api: string;

/** Starts a server on the database, its clock `days` ahead of the machine's (CLOCK_OFFSET_DAYS). */
async function start(days = 0) {
  if (app) await app.stop();
  app = await createApplication({
    databaseUrl,
    clockOffsetDays: days,
    channexWebhookKey: WEBHOOK_KEY,
    channexApiKey: API_KEY,
    channexBaseUrl: channexUrl,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

beforeAll(async () => {
  channexServer = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      if (failing > 0) {
        failing -= 1;
        response.writeHead(503).end();
        return;
      }
      received.push({
        path: request.url ?? '',
        key: request.headers['api-key'] as string | undefined,
        booking: (JSON.parse(body) as { booking: Record<string, unknown> }).booking,
      });
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ data: { id: 'channex-1' } }));
    });
  });
  await new Promise<void>(resolve => channexServer.listen(0, '127.0.0.1', resolve));
  channexUrl = `http://127.0.0.1:${(channexServer.address() as AddressInfo).port}`;
  databaseUrl = await createEphemeralUrl();
});

afterAll(async () => {
  if (app) await app.stop();
  await new Promise(resolve => channexServer.close(resolve));
});

const request = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: Record<string, unknown> };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

const password = 'a-long-password';
async function signIn(email: string): Promise<string> {
  const login = await request('POST', '/accounts/login', { email, password });
  return ((await login.json()) as { token: string }).token;
}
async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password, roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  return signIn(email);
}

const day = (inDays: number) => new Date(Date.now() + inDays * 86_400_000).toISOString().slice(0, 10);

type Activity = {
  entries: { kind: string; subject: string; bookingId: string | null; reason: string | null }[];
  notTold: { bookingId: string; subject: string }[];
};
async function activityUntil(
  connectionId: string,
  token: string,
  until: (activity: Activity) => boolean,
): Promise<Activity> {
  let activity: Activity | null = null;
  for (let attempt = 0; attempt < 300; attempt++) {
    activity = (await (
      await request('GET', `/channel-connections/${connectionId}/activity`, undefined, token)
    ).json()) as Activity;
    if (until(activity)) return activity;
    await sleep(50);
  }
  throw new Error(`The activity never came to what was awaited: ${JSON.stringify(activity)}`);
}

describe('Distribution → Hotels → Booking, and Booking → Distribution, with Channex', () => {
  it('closes a unit Channex says is not free, tells a booking of the other, and tells it again from the outbox once Channex answers', async () => {
    await start();
    const owner = await account('hotel-distribution-owner@example.com', ['host']);
    await command(
      'PUT',
      '/hosts/me/trader',
      { legalName: 'Hotel Azul Lda', registrationNumber: 'PT 509 000 000', address: 'Rua Azul 1, Porto' },
      owner,
    );
    const organisationId = (await command('POST', '/organisations', { name: 'Hotel Azul' }, owner)).result!
      .id as string;
    const establishmentId = (
      await command(
        'POST',
        '/establishments',
        {
          organisationId,
          name: 'Hotel Azul',
          description: 'A hotel by the river',
          address: 'Rua Azul 1',
          city: 'Porto',
          country: 'PT',
          currency: 'EUR',
          receptionHours: { from: '07:00', to: '23:00' },
        },
        owner,
      )
    ).result!.id as string;
    await command('POST', `/establishments/${establishmentId}/publish`, undefined, owner);
    const roomTypeId = (
      await command(
        'POST',
        `/establishments/${establishmentId}/room-types`,
        { name: 'Double room', description: 'Two guests', capacity: 2, nightlyPrice: 9000 },
        owner,
      )
    ).result!.id as string;
    const unitIds = (
      await command('POST', `/establishments/${establishmentId}/room-types/${roomTypeId}/units`, { count: 2 }, owner)
    ).result!.unitIds as string[];

    // The connection answers the hotel code the owner enters in Channex for the property (ADR 162).
    const connection = (
      await command(
        'POST',
        `/establishments/${establishmentId}/channel-connection`,
        { propertyId: 'hotel-azul' },
        owner,
      )
    ).result!;
    const connectionId = connection.id as string;
    const hotelCode = connection.hotelCode as string;
    expect(
      (
        await command(
          'PUT',
          `/channel-connections/${connectionId}/mapping`,
          { mappings: [{ roomTypeId, channelRoomTypeId: 'DBL', channelRateId: 'BAR' }] },
          owner,
        )
      ).status,
    ).toBe('SUCCESS');

    // Channex says one room of two is free on the stay's nights: the last unit is closed, and no traveller may hold it.
    const [checkIn, last, checkOut] = [day(20), day(21), day(22)];
    const pushed = await request(
      'POST',
      '/channel-manager/webhook',
      {
        data: [
          {
            type: 'changes_notification',
            attributes: {
              request_id: 'req-1',
              hotel_code: hotelCode,
              changes: [
                {
                  availability_changes: {
                    room_type_id: 'DBL',
                    rate_plan_id: 'BAR',
                    date_from: checkIn,
                    date_to: last,
                    availability: 1,
                  },
                },
              ],
            },
          },
        ],
      },
      undefined,
      { 'api-key': WEBHOOK_KEY },
    );
    expect(pushed.status).toBe(200);
    await activityUntil(connectionId, owner, activity => activity.entries.some(each => each.kind === 'received'));

    const traveller = await account('hotel-distribution-traveller@example.com', ['traveller']);
    let closed: Settled = { status: 'PENDING' };
    for (let attempt = 0; attempt < 100 && closed.status !== 'ERROR'; attempt++) {
      closed = await command('POST', '/quotes', { listingId: unitIds[1], checkIn, checkOut, guests: 2 }, traveller);
      if (closed.status !== 'ERROR') await sleep(50);
    }
    expect(closed.status).toBe('ERROR');

    // A booking of the free unit is told to Channex; Channex does not answer the first time.
    failing = 1;
    const quote = await command('POST', '/quotes', { listingId: unitIds[0], checkIn, checkOut, guests: 2 }, traveller);
    expect(quote.status).toBe('SUCCESS');
    const booked = await command('POST', '/bookings', { quoteId: quote.result!.id }, traveller);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id as string;

    const failed = await activityUntil(connectionId, owner, activity =>
      activity.notTold.some(each => each.bookingId === bookingId),
    );
    expect(failed.notTold).toEqual([expect.objectContaining({ bookingId, subject: 'reservation' })]);
    expect(received).toEqual([]);

    // A second server on the same database, a day later, relays what the first could not tell, its minute to wait past (ADR 183):
    // Channex answers now, and the booking is told once.
    await start(1);
    const token = await signIn('hotel-distribution-owner@example.com');
    const told = await activityUntil(connectionId, token, activity =>
      activity.entries.some(each => each.kind === 'told' && each.bookingId === bookingId),
    );
    expect(told.notTold).toEqual([]);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      path: '/api/v1/channel_webhooks/open_channel/new_booking',
      key: API_KEY,
      booking: {
        status: 'new',
        hotel_code: hotelCode,
        reservation_id: bookingId,
        arrival_date: checkIn,
        departure_date: checkOut,
        currency: 'EUR',
        payment_collect: 'ota',
        rooms: [expect.objectContaining({ room_type_code: 'DBL' })],
      },
    });
    await sleep(500);
    expect(received).toHaveLength(1);
  });
});
