import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The stays taken elsewhere, over HTTP (the outside-stays storm): the events of an outside calendar become stays the host completes,
 * a stay is recorded by hand and cancelled, each channel says whether it collects the tourist tax, and the host reads what they earned
 * elsewhere, the tax they have to declare, and their dashboard with each stay taken elsewhere marked. A city's cap counts those nights.
 */
const ADMIN = 'admin-outside-stays@example.com';
const DAY_MS = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const ical = (offset: number) => day(offset).replace(/-/g, '');

const outside = new Map<string, string>();
let outsideServer: Server;
let outsideUrl: string;
/** Where the outside calendars really answer: this machine, behind the public name the guarded fetch is shown (ADR 157). */
let localCalendars: string;
const calendarNetwork = {
  resolve: async () => ['93.184.216.34'],
  fetch: ((input: string | URL | Request, init?: RequestInit) =>
    fetch(String(input).replace('https://calendars.example', localCalendars), init)) as typeof fetch,
};

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  outsideServer = createServer((req, res) => {
    const body = outside.get(req.url ?? '');
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/calendar' }).end(body ?? 'Not found');
  });
  await new Promise<void>(resolve => outsideServer.listen(0, '127.0.0.1', resolve));
  localCalendars = `http://127.0.0.1:${(outsideServer.address() as AddressInfo).port}`;
  outsideUrl = 'https://calendars.example';

  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    calendarNetwork,
    jobsIntervalSeconds: 1,
    adminEmails: ADMIN,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await new Promise(resolve => outsideServer.close(resolve));
});

const calendarOf = (...events: [string, number, number][]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...events.flatMap(([uid, start, end]) => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART;VALUE=DATE:${ical(start)}`,
      `DTEND;VALUE=DATE:${ical(end)}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');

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
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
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
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function listing(token: string, city: string): Promise<string> {
  const body = {
    title: 'A place',
    city,
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  };
  const id = (await command('POST', '/listings', body, token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const read = async <T>(path: string, token?: string): Promise<{ status: number; body: T }> => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as T };
};

type Stay = {
  id: string;
  source: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  channel: string | null;
  guestName: string | null;
  guests: number | null;
  amount: number | null;
  currency: string | null;
  status: string;
};

describe('Stays taken elsewhere', () => {
  it('records a stay by hand, which takes its nights, refuses taken nights and values by name, completes and cancels it', async () => {
    const host = await account('host-outside-1@example.com', ['host']);
    const stranger = await account('stranger-outside-1@example.com', ['host']);
    const id = await listing(host, 'Lisbon');

    const recorded = await command(
      'POST',
      `/listings/${id}/outside-stays`,
      { from: '2027-04-01', to: '2027-04-04', channel: 'phone', guestName: 'Ada', guests: 2 },
      host,
    );
    expect(recorded.status).toBe('SUCCESS');
    const stayId = recorded.result!.id;

    const calendar = await read<{ date: string; available: boolean }[]>(
      `/listings/${id}/calendar?from=2027-04-01&to=2027-04-05`,
    );
    expect(calendar.body.map(night => night.available)).toEqual([false, false, false, true]);

    expect(
      await command('POST', `/listings/${id}/outside-stays`, { from: '2027-04-03', to: '2027-04-06' }, host),
    ).toMatchObject({ status: 'ERROR', error: 'NightsNotAvailable' });
    expect(
      await command(
        'POST',
        `/listings/${id}/outside-stays`,
        { from: '2027-05-01', to: '2027-05-02', channel: 'fax' },
        host,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidOutsideChannel' });
    expect(
      await command('POST', `/listings/${id}/outside-stays`, { from: '2027-05-01', to: '2027-05-02' }, stranger),
    ).toMatchObject({ status: 'ERROR' });
    expect((await request('POST', `/listings/${id}/outside-stays`, { from: '2027-05-01' }, host)).status).toBe(400);
    expect(
      (await request('POST', `/listings/${id}/outside-stays`, { from: '2027-05-01', to: '2027-05-02' })).status,
    ).toBe(401);

    expect(await command('PUT', `/outside-stays/${stayId}`, { amount: 45000 }, host)).toMatchObject({
      status: 'ERROR',
      error: 'OutsideAmountWithoutCurrency',
    });
    expect(await command('PUT', `/outside-stays/${stayId}`, { guests: 0 }, host)).toMatchObject({
      error: 'InvalidOutsideGuests',
    });
    expect(await command('PUT', `/outside-stays/${stayId}`, { amount: 45000, currency: 'EUR' }, host)).toMatchObject({
      status: 'SUCCESS',
    });

    const stays = await read<Stay[]>(`/listings/${id}/outside-stays`, host);
    expect(stays.status).toBe(200);
    expect(stays.body).toEqual([
      expect.objectContaining({
        id: stayId,
        source: 'recorded',
        checkIn: '2027-04-01',
        checkOut: '2027-04-04',
        nights: 3,
        channel: 'phone',
        guestName: 'Ada',
        guests: 2,
        amount: 45000,
        currency: 'EUR',
        status: 'active',
      }),
    ]);
    expect((await read(`/listings/${id}/outside-stays`, stranger)).status).toBe(404);
    expect((await read(`/listings/${id}/outside-stays`)).status).toBe(401);

    expect(await command('POST', `/outside-stays/${stayId}/cancel`, undefined, host)).toMatchObject({
      status: 'SUCCESS',
    });
    const freed = await read<{ available: boolean }[]>(`/listings/${id}/calendar?from=2027-04-01&to=2027-04-04`);
    expect(freed.body.every(night => night.available)).toBe(true);
    expect((await read<Stay[]>(`/listings/${id}/outside-stays`, host)).body[0].status).toBe('cancelled');
  });

  it('gives each event of an outside calendar its stay, its channel guessed from its host, which can be completed but not cancelled', async () => {
    const host = await account('host-outside-2@example.com', ['host']);
    const id = await listing(host, 'Porto');
    outside.set('/2.ics', calendarOf(['e1', 10, 13]));

    const linked = await command('PUT', `/listings/${id}/imported-calendars`, { urls: [`${outsideUrl}/2.ics`] }, host);
    expect(linked.status).toBe('SUCCESS');

    let stays: Stay[] = [];
    for (let attempt = 0; attempt < 100 && stays.length === 0; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      stays = (await read<Stay[]>(`/listings/${id}/outside-stays`, host)).body;
    }
    // The calendar's host is no channel's: its channel is other (OutsideChannel.spec reads airbnb, booking.com and vrbo).
    expect(stays).toEqual([
      expect.objectContaining({
        source: 'imported',
        checkIn: day(10),
        checkOut: day(13),
        channel: 'other',
        status: 'active',
      }),
    ]);

    expect(await command('PUT', `/outside-stays/${stays[0].id}`, { guestName: 'Grace' }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await command('POST', `/outside-stays/${stays[0].id}/cancel`, undefined, host)).toMatchObject({
      status: 'ERROR',
      error: 'ImportedStayNotCancellable',
    });
  });

  it('says which channel collects the tourist tax, airbnb by default, and refuses a channel not in the list by name', async () => {
    const host = await account('host-outside-3@example.com', ['host']);
    const traveller = await account('traveller-outside-3@example.com', ['traveller']);

    const channels = await read<{ channel: string; collects: boolean }[]>('/hosts/me/channels', host);
    expect(channels.body.filter(each => each.collects).map(each => each.channel)).toEqual(['airbnb']);

    expect(await command('PUT', '/hosts/me/channels/vrbo/tourist-tax', { collects: true }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await command('PUT', '/hosts/me/channels/airbnb/tourist-tax', { collects: false }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await command('PUT', '/hosts/me/channels/fax/tourist-tax', { collects: true }, host)).toMatchObject({
      error: 'InvalidOutsideChannel',
    });
    expect((await request('PUT', '/hosts/me/channels/vrbo/tourist-tax', {}, host)).status).toBe(400);
    expect((await read('/hosts/me/channels', traveller)).status).toBe(403);

    const after = await read<{ channel: string; collects: boolean }[]>('/hosts/me/channels', host);
    expect(after.body.filter(each => each.collects).map(each => each.channel)).toEqual(['vrbo']);
  });
});

describe('Regulations → Booking (CityNightCaps, CityTouristTaxes)', () => {
  it('answers what the host earned elsewhere by month and the tax they declare, by city and month, for the channels that do not collect it', async () => {
    const admin = await account(ADMIN, ['host']);
    const host = await account('host-outside-4@example.com', ['host']);
    const id = await listing(host, 'Braga');
    const set = await request(
      'PUT',
      '/admin/cities/Braga/tourist-tax',
      { kind: 'per-guest-night', amount: 200 },
      admin,
    );
    expect(set.status).toBe(200);

    const record = (body: Record<string, unknown>) => command('POST', `/listings/${id}/outside-stays`, body, host);
    expect(
      (
        await record({
          from: '2027-06-01',
          to: '2027-06-04',
          channel: 'phone',
          guests: 2,
          amount: 30000,
          currency: 'EUR',
        })
      ).status,
    ).toBe('SUCCESS');
    expect(
      (
        await record({
          from: '2027-06-10',
          to: '2027-06-12',
          channel: 'airbnb',
          guests: 2,
          amount: 20000,
          currency: 'EUR',
        })
      ).status,
    ).toBe('SUCCESS');

    const earnings = await read<unknown[]>('/hosts/me/outside-earnings?year=2027', host);
    expect(earnings).toEqual({ status: 200, body: [{ month: '2027-06', currency: 'EUR', amount: 50000, stays: 2 }] });
    expect((await read('/hosts/me/outside-earnings?year=twenty', host)).status).toBe(400);

    // The phone stay's 3 nights at 2 guests owe 3 × 2 × 2.00; Airbnb collects the tax of its own stay.
    const tax = await read<unknown[]>('/hosts/me/tourist-tax-to-declare?year=2027', host);
    expect(tax).toEqual({
      status: 200,
      body: [{ city: 'Braga', month: '2027-06', nights: 3, guestNights: 6, currency: 'EUR', amount: 1200 }],
    });
  });

  it("marks the stays taken elsewhere in the host's bookings and occupancy, and counts their nights against the city's cap", async () => {
    const admin = await account(ADMIN, ['host']);
    const host = await account('host-outside-5@example.com', ['host']);
    const traveller = await account('traveller-outside-5@example.com', ['traveller']);
    const id = await listing(host, 'Aveiro');
    await command('POST', `/listings/${id}/outside-stays`, { from: '2027-03-01', to: '2027-03-04' }, host);

    const bookings = await read<{ elsewhere: boolean; checkIn: string }[]>(
      '/hosts/me/bookings?from=2027-03-01&to=2027-03-31',
      host,
    );
    expect(bookings.body).toEqual([
      expect.objectContaining({ elsewhere: true, checkIn: '2027-03-01', source: 'recorded' }),
    ]);

    const occupancy = await read<Record<string, unknown>[]>('/hosts/me/occupancy?from=2027-03-01&to=2027-03-31', host);
    expect(occupancy.body).toEqual([
      expect.objectContaining({
        listingId: id,
        availableNights: 30,
        bookedNights: 0,
        elsewhereNights: 3,
        occupancy: 10,
      }),
    ]);

    const cap = await request('PUT', '/admin/cities/Aveiro/night-cap', { nights: 5 }, admin);
    expect(cap.status).toBe(200);
    const quote = (checkIn: string, checkOut: string) =>
      command('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller);
    const book = async (checkIn: string, checkOut: string) =>
      command('POST', '/bookings', { quoteId: (await quote(checkIn, checkOut)).result!.id }, traveller);

    expect(await book('2027-05-01', '2027-05-04')).toMatchObject({ status: 'ERROR', error: 'NightCapReached' });
    expect(await book('2027-05-01', '2027-05-03')).toMatchObject({ status: 'SUCCESS' });
    expect(await read(`/listings/${id}/nights-booked?year=2027`, host)).toMatchObject({
      body: { nights: 2, elsewhereNights: 3, cap: 5 },
    });
  });
});

describe('Listings → Booking (ListingTerms)', () => {
  it('records a stay taken elsewhere at the listing the listing request answered, and reads it there by that id', async () => {
    const host = await account('host-outside-6@example.com', ['host']);
    const listingId = await listing(host, 'Faro');

    const stayId = (
      await command('POST', `/listings/${listingId}/outside-stays`, { from: '2027-08-01', to: '2027-08-03' }, host)
    ).result!.id;
    const stays = await read<{ id: string; listingId: string }[]>(`/listings/${listingId}/outside-stays`, host);
    expect(stays.body).toEqual([expect.objectContaining({ id: stayId, listingId })]);
    expect((await read(`/listings/unknown-listing/outside-stays`, host)).status).toBe(404);
  });
});

describe('Accounts → Booking (Collaborators, Hosts)', () => {
  it('answers the host the sign-up made with the stays taken elsewhere they recorded, and refuses an account that is not a host', async () => {
    const host = await account('host-outside-7@example.com', ['host']);
    const traveller = await account('traveller-outside-7@example.com', ['traveller']);
    const hostId = (await read<{ id: string }>('/accounts/me', host)).body.id;
    expect(hostId).toEqual(expect.any(String));
    const listingId = await listing(host, 'Evora');

    const stayId = (
      await command('POST', `/listings/${listingId}/outside-stays`, { from: '2027-09-01', to: '2027-09-04' }, host)
    ).result!.id;
    const hosted = await read<{ id: string; elsewhere: boolean }[]>(
      '/hosts/me/bookings?from=2027-09-01&to=2027-09-30',
      host,
    );
    expect(hosted.body).toEqual([expect.objectContaining({ id: stayId, elsewhere: true })]);

    expect((await read('/hosts/me/channels', traveller)).status).toBe(403);
    expect((await read('/hosts/me/outside-earnings?year=2027', traveller)).status).toBe(403);
    expect(
      await command(
        'POST',
        `/listings/${listingId}/outside-stays`,
        { from: '2027-10-01', to: '2027-10-02' },
        traveller,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'NotTheStayHost' });
  });
});
