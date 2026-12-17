import { createHmac, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * Event venues over HTTP (the event-venues storm): a host makes a listing an event venue, let by the day on request with a deposit; a
 * search finds it by the people it receives and the events it takes; a renter asks for an event it takes, with a message, once their card
 * is verified at the provider; once the request is accepted, the deposit is held on that card the day before the event, by a sweep. A
 * hold the card refuses is told to both sides; the renter has another card verified and asks again, or the host keeps the event without
 * it. Three days after the event the deposit is let go of, unless the host claimed a damage in time, which an administrator decides: what
 * is decided is taken from it. The application runs against a fake of the provider and of the notice service, and is restarted on the
 * same database with a later `CLOCK_OFFSET_DAYS`, which is how the days pass.
 */
const ADMIN = 'event-venues-admin@example.com';
const PROVIDER_KEY = 'sk_test_event_venues';
const WEBHOOK_SECRET = 'whsec_test_event_venues';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const CITY = 'Vila Festa';

type Settled = { status: string; result?: Record<string, unknown> & { id: string }; error?: string };
type Deposit = {
  bookingId: string;
  digest: string;
  amount: number;
  currency: string;
  status: string;
  holdOn: string;
  releaseOn: string;
  failure: string | null;
  claimed: boolean;
  claimId: string | null;
  captured: number | null;
};

/** The provider: card checks, deposits held (refused on a card it declines), released and captured, as it was asked. */
const declined = new Set<string>();
const cardChecks: { reference: string }[] = [];
const holds: { id: string; cardCheck: string; amount: number; reference: string; idempotencyKey?: string }[] = [];
const released: string[] = [];
const captured: { hold: string; amount: number }[] = [];
/** The notice service: every notice it is offered. */
const offers: Record<string, unknown>[] = [];

let provider: Server;
let providerUrl: string;
let notices: Server;
let notifyUrl: string;
let databaseUrl: string;
let app: FastifyApplication;
let api: string;

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

beforeAll(async () => {
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return json(response, 401, { error: 'key' });
      const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
      const url = request.url ?? '';
      if (url === '/card-checks') {
        cardChecks.push({ reference: body.reference as string });
        const id = `cs_setup_${cardChecks.length}`;
        return json(response, 201, { id, status: 'open', checkUrl: `https://provider.test/setup/${id}` });
      }
      if (url === '/deposits') {
        const key = request.headers['idempotency-key'] as string | undefined;
        const again = holds.find(hold => key !== undefined && hold.idempotencyKey === key);
        const hold = again ?? {
          id: `pi_hold_${holds.length + 1}`,
          cardCheck: body.cardCheck as string,
          amount: body.amount as number,
          reference: body.reference as string,
          idempotencyKey: key,
        };
        if (!again) holds.push(hold);
        const refused = declined.has(hold.cardCheck);
        return json(response, 201, {
          id: refused ? '' : hold.id,
          amount: hold.amount,
          currency: body.currency,
          reference: hold.reference,
          status: refused ? 'failed' : 'held',
          ...(refused ? { reason: 'card_declined' } : {}),
        });
      }
      const release = /^\/deposits\/([^/]+)\/release$/.exec(url);
      if (release) {
        released.push(decodeURIComponent(release[1]));
        return json(response, 200, { status: 'released' });
      }
      const capture = /^\/deposits\/([^/]+)\/capture$/.exec(url);
      if (capture) {
        captured.push({ hold: decodeURIComponent(capture[1]), amount: body.amount as number });
        return json(response, 200, { status: 'captured' });
      }
      return json(response, 404, { error: 'not here' });
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;

  notices = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      offers.push(JSON.parse(raw) as Record<string, unknown>);
      response.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => notices.listen(0, '127.0.0.1', resolve));
  notifyUrl = `http://127.0.0.1:${(notices.address() as AddressInfo).port}/notify`;

  databaseUrl = await createEphemeralUrl();
});
afterAll(async () => {
  if (app) await app.stop();
  await new Promise<void>(resolve => provider.close(() => resolve()));
  await new Promise<void>(resolve => notices.close(() => resolve()));
});

/** The server at `clockOffsetDays` days from now, on the one database; the one running before is stopped. */
async function at(clockOffsetDays: number) {
  if (app) await app.stop();
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails: ADMIN,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    notifyUrl,
    jobsIntervalSeconds: 1,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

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

/** A command answered at once, as request 1 says: 200 with its result, or a refusal named by its rule. */
async function act(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const response = await request(method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { status: 'SUCCESS', result: payload as Settled['result'] };
  return { status: 'ERROR', error: payload.error as string };
}

const read = async <T = Record<string, unknown>>(path: string, token?: string) => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as T };
};

type Person = { token: string; id: string };
async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** A webhook of the provider, signed as the provider signs it (request 26). */
async function webhook(type: string, data: Record<string, unknown>): Promise<number> {
  const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
  return (
    await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
      body: raw,
    })
  ).status;
}

/** The traveller's card, verified at the provider: a new check is started (`another` once one is verified) and the provider says so. */
async function verifyCard(traveller: Person, another = false): Promise<string> {
  const check = await command('POST', '/travellers/me/card-check', another ? { another: true } : {}, traveller.token);
  expect(check.status).toBe('SUCCESS');
  const id = `cs_setup_${cardChecks.length}`;
  expect(await webhook('card.verified', { id, reference: cardChecks[cardChecks.length - 1].reference })).toBe(200);
  await waitFor(
    () => read<{ status: string }>('/travellers/me/card-check', traveller.token),
    checked => checked.body.status === 'verified',
  );
  return id;
}

function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function waitFor<T>(readIt: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await readIt();
  for (let attempt = 0; attempt < 300 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    value = await readIt();
  }
  if (!done(value)) throw new Error(`The condition never held: ${JSON.stringify(value)}`);
  return value;
}

const deposit = async (bookingId: string, token: string) =>
  (await read<Deposit>(`/bookings/${bookingId}/deposit`, token)).body;
const depositUntil = (bookingId: string, token: string, status: string) =>
  waitFor(
    () => deposit(bookingId, token),
    found => found.status === status,
  );

/** A venue asked for and accepted: quoted, asked with an event and a message, accepted by the host. */
async function bookEvent(venueId: string, host: Person, traveller: Person, from: number, to: number): Promise<string> {
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId: venueId, checkIn: day(from), checkOut: day(to), guests: 60 },
    traveller.token,
  );
  expect(quoted.status).toBe('SUCCESS');
  const booked = await command(
    'POST',
    '/bookings',
    {
      quoteId: quoted.result!.id,
      eventType: 'wedding',
      introduction: 'Our wedding, sixty people, no music after midnight.',
    },
    traveller.token,
  );
  expect(booked.status).toBe('SUCCESS');
  const bookingId = booked.result!.id;
  expect((await command('POST', `/bookings/${bookingId}/accept`, undefined, host.token)).status).toBe('SUCCESS');
  // Paid to its host directly, so that it does not lapse unpaid before its event: a lapsed booking lets its deposit go.
  expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token)).status).toBe('SUCCESS');
  return bookingId;
}

let host: Person;
let traveller: Person;
let other: Person;
let admin: Person;
let venueId: string;
/** Held, then claimed against: the first event, from day 10 to day 12. */
let claimedBooking: string;
/** Held, then let go of after its day: the second event, from day 20 to day 21. */
let releasedBooking: string;
/** Refused on the renter's card, then kept without a deposit by the host: the third event, from day 30 to day 31. */
let waivedBooking: string;
/** The card the traveller verified after the first was refused. */
let anotherCard: string;

describe('Listings → Booking', () => {
  it('lets a listing made an event venue be found by the people it receives and the events it takes, and quoted by the day', async () => {
    await at(0);
    host = await account('event-venues-host@example.com', ['host']);
    traveller = await account('event-venues-traveller@example.com', ['traveller']);
    other = await account('event-venues-other@example.com', ['traveller']);
    admin = await account(ADMIN, ['traveller']);

    // The events a venue may take, in the reader's language.
    const types = await read<{ name: string; label: string }[]>('/event-types');
    expect(types.status).toBe(200);
    expect(types.body.map(type => type.name)).toEqual(
      expect.arrayContaining([
        'wedding',
        'birthday',
        'family-party',
        'seminar',
        'association-party',
        'concert',
        'other',
      ]),
    );

    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'The village hall',
        city: CITY,
        capacity: 2,
        nightlyPrice: 40000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host.token,
    );
    venueId = drafted.result!.id;

    // The venue's settings are the domain's to refuse.
    const venue = { venue: true, attendees: 120, sleeps: 0, eventTypes: ['wedding', 'birthday'], deposit: 50000 };
    expect(
      await command('PUT', `/listings/${venueId}/event-venue`, { ...venue, attendees: 0 }, host.token),
    ).toMatchObject({
      error: 'InvalidAttendees',
    });
    expect(
      await command('PUT', `/listings/${venueId}/event-venue`, { ...venue, sleeps: 17 }, host.token),
    ).toMatchObject({
      error: 'InvalidSleepers',
    });
    expect(
      await command('PUT', `/listings/${venueId}/event-venue`, { ...venue, eventTypes: ['rave'] }, host.token),
    ).toMatchObject({ error: 'UnknownEventType' });
    expect(
      await command('PUT', `/listings/${venueId}/event-venue`, { ...venue, eventTypes: [] }, host.token),
    ).toMatchObject({ error: 'NoEventTypeTaken' });
    expect(
      await command('PUT', `/listings/${venueId}/event-venue`, { ...venue, deposit: 300001 }, host.token),
    ).toMatchObject({ error: 'InvalidDeposit' });
    expect((await command('PUT', `/listings/${venueId}/event-venue`, venue, host.token)).status).toBe('SUCCESS');

    // Always on request, never free.
    expect(await command('PUT', `/listings/${venueId}/booking-mode`, { mode: 'instant' }, host.token)).toMatchObject({
      error: 'VenueIsOnRequest',
    });
    expect(await command('PUT', `/listings/${venueId}/free-hosting`, { free: true }, host.token)).toMatchObject({
      error: 'VenueIsNotFree',
    });
    expect((await read(`/listings/${venueId}`, host.token)).body).toMatchObject({
      bookingMode: 'request',
      eventVenue: { attendees: 120, sleeps: 0, eventTypes: ['wedding', 'birthday'], deposit: 50000 },
    });
    expect((await command('POST', `/listings/${venueId}/publish`, undefined, host.token)).status).toBe('SUCCESS');

    // Found by the people it receives, which are not its capacity, and by the events it takes.
    const search = (query: string) => read<{ id: string }[]>(`/listings?city=${encodeURIComponent(CITY)}&${query}`);
    expect((await search('guests=100&venues=true')).body).toEqual([
      expect.objectContaining({
        id: venueId,
        venue: { attendees: 120, sleeps: 0, eventTypes: ['wedding', 'birthday'], deposit: 50000 },
      }),
    ]);
    expect((await search('guests=100&eventType=wedding')).body.map(found => found.id)).toEqual([venueId]);
    expect((await search('eventType=concert')).body).toEqual([]);
    expect((await search('guests=121')).body).toEqual([]);
    expect((await search('venues=maybe')).status).toBe(400);
    expect((await search('eventType=Rave!')).status).toBe(400);

    // Quoted by the day, for the people it receives and those it sleeps, 1 to 3 days.
    const quote = (body: Record<string, unknown>) =>
      command(
        'POST',
        '/quotes',
        { listingId: venueId, checkIn: day(10), checkOut: day(12), guests: 60, ...body },
        traveller.token,
      );
    expect(await quote({ guests: 121 })).toMatchObject({ error: 'TooManyAttendees' });
    expect(await quote({ sleepers: 1 })).toMatchObject({ error: 'TooManySleepers' });
    expect(await quote({ checkOut: day(14) })).toMatchObject({ error: 'EventTooLong' });
    const quoted = await quote({});
    expect(quoted.status).toBe('SUCCESS');
    expect((await read(`/quotes/${quoted.result!.id}`, traveller.token)).body).toMatchObject({ total: 80000 });
  });
});

describe('Booking → Payments', () => {
  it('asks for a deposit once a request for an event, asked with a verified card, is accepted', async () => {
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: venueId, checkIn: day(10), checkOut: day(12), guests: 60 },
      traveller.token,
    );
    const quoteId = quoted.result!.id;

    // An event the venue takes, a message to its host, and a card verified at the provider.
    expect(await command('POST', '/bookings', { quoteId, introduction: 'Hello' }, traveller.token)).toMatchObject({
      error: 'EventTypeNotTaken',
    });
    expect(
      await command('POST', '/bookings', { quoteId, introduction: 'Hello', eventType: 'concert' }, traveller.token),
    ).toMatchObject({ error: 'EventTypeNotTaken' });
    expect(await command('POST', '/bookings', { quoteId, eventType: 'wedding' }, traveller.token)).toMatchObject({
      error: 'IntroductionMissing',
    });
    expect(
      await command('POST', '/bookings', { quoteId, eventType: 'wedding', introduction: 'Hello' }, traveller.token),
    ).toMatchObject({ error: 'CardNotVerified' });

    // The first card the traveller verifies is one the provider will refuse to hold a deposit on.
    declined.add(await verifyCard(traveller));
    await verifyCard(other);

    claimedBooking = await bookEvent(venueId, host, traveller, 10, 12);
    expect((await read(`/bookings/${claimedBooking}`, host.token)).body).toMatchObject({
      status: 'confirmed',
      event: { type: 'wedding', attendees: 60, sleepers: 0, deposit: 50000 },
    });
    releasedBooking = await bookEvent(venueId, host, other, 20, 21);
    waivedBooking = await bookEvent(venueId, host, traveller, 30, 31);

    // The deposit the very booking asked for, found in Payments by its id: asked, to be held the day before.
    expect(await depositUntil(claimedBooking, traveller.token, 'requested')).toEqual({
      bookingId: claimedBooking,
      amount: 50000,
      currency: 'EUR',
      status: 'requested',
      holdOn: day(9),
      releaseOn: day(15),
      failure: null,
      claimed: false,
      claimId: null,
      captured: null,
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    // Its host side reads it too; nobody else does.
    expect((await read(`/bookings/${claimedBooking}/deposit`, host.token)).status).toBe(200);
    expect((await read(`/bookings/${claimedBooking}/deposit`, other.token)).status).toBe(404);
    expect((await read(`/bookings/${claimedBooking}/deposit`)).status).toBe(401);
    expect(holds).toHaveLength(0);
  });
});

describe('Payments → Notifications', () => {
  it('tells the traveller and the host when the card refuses the hold, then holds it again on another card', async () => {
    await at(9);
    // The day before the event, the sweep asks the provider: the card refuses it.
    const failed = await depositUntil(claimedBooking, traveller.token, 'hold-failed');
    expect(failed).toMatchObject({ failure: 'card_declined' });

    // Each side is offered a notice about the very booking.
    const told = await waitFor(
      async () => offers.filter(offer => offer.kind === 'deposit-hold-failed' && offer.bookingId === claimedBooking),
      found => found.length >= 2,
    );
    expect(told.map(offer => [offer.accountId, offer.side]).sort()).toEqual(
      [
        [host.id, 'host'],
        [traveller.id, 'traveller'],
      ].sort(),
    );

    // Only the traveller asks again, and once another card is verified.
    expect(await command('POST', `/bookings/${claimedBooking}/deposit/hold`, undefined, host.token)).toMatchObject({
      error: 'NotTheDepositTraveller',
    });
    expect(await command('POST', `/travellers/me/card-check`, { another: true }, traveller.token)).toMatchObject({
      status: 'SUCCESS',
      result: { status: 'started' },
    });
    expect(await command('POST', `/bookings/${claimedBooking}/deposit/hold`, undefined, traveller.token)).toMatchObject(
      {
        error: 'NoVerifiedCard',
      },
    );
    const id = `cs_setup_${cardChecks.length}`;
    anotherCard = id;
    expect(await webhook('card.verified', { id, reference: cardChecks[cardChecks.length - 1].reference })).toBe(200);
    await waitFor(
      () => read<{ status: string }>('/travellers/me/card-check', traveller.token),
      checked => checked.body.status === 'verified',
    );
    expect(await command('POST', `/bookings/${claimedBooking}/deposit/hold`, undefined, traveller.token)).toMatchObject(
      {
        status: 'SUCCESS',
        result: { status: 'held', failure: null },
      },
    );
    expect(holds.filter(hold => hold.reference === `deposit:${claimedBooking}`).map(hold => hold.cardCheck)).toEqual([
      'cs_setup_1',
      id,
    ]);
    // Held once: a hold asked again of a held deposit is refused.
    expect(await command('POST', `/bookings/${claimedBooking}/deposit/hold`, undefined, traveller.token)).toMatchObject(
      {
        error: 'DepositHoldNotFailed',
      },
    );
  });
});

describe('Support → Payments', () => {
  it("takes from the deposit what an administrator decided of the host's damage claim, found by the claim's id", async () => {
    // A damage is claimed by the host side, never above the deposit.
    expect(
      await act(
        'POST',
        `/bookings/${claimedBooking}/damage-claims`,
        { amount: 20000, description: 'A table' },
        traveller.token,
      ),
    ).toMatchObject({ error: 'NotAllowed' });
    expect(
      await act(
        'POST',
        `/bookings/${claimedBooking}/damage-claims`,
        { amount: 50001, description: 'A table' },
        host.token,
      ),
    ).toMatchObject({ error: 'DamageAboveDeposit' });
    expect(
      await act(
        'POST',
        `/bookings/${releasedBooking}/damage-claims`,
        { amount: 100, description: 'A chair' },
        host.token,
      ),
    ).toMatchObject({ error: 'NoDepositHeld' });
    const opened = await act(
      'POST',
      `/bookings/${claimedBooking}/damage-claims`,
      { amount: 20000, description: 'A broken table' },
      host.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const claimId = opened.result!.id;
    expect((await read(`/claims/${claimId}`, host.token)).body).toMatchObject({
      kind: 'damage',
      openedBy: 'host',
      amount: 20000,
      status: 'open',
    });

    // Payments keeps the deposit held for the decision, under the very claim.
    expect(
      await waitFor(
        () => deposit(claimedBooking, host.token),
        found => found.claimId === claimId,
      ),
    ).toMatchObject({ status: 'held', claimed: true, claimId });

    // An administrator decides it for the host, for less than was claimed.
    expect(
      (
        await act(
          'POST',
          `/admin/claims/${claimId}/decide`,
          { outcome: 'host', note: 'Seen on the photos', amount: 15000 },
          admin.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(await depositUntil(claimedBooking, traveller.token, 'captured')).toMatchObject({ captured: 15000, claimId });
    const hold = holds.find(
      found => found.reference === `deposit:${claimedBooking}` && !declined.has(found.cardCheck),
    )!;
    expect(captured).toEqual([{ hold: hold.id, amount: 15000 }]);
  });
});

describe('Payments → Support', () => {
  it('refuses a damage claimed once the deposit is released, and lets it go three days after the event', async () => {
    await at(19);
    await depositUntil(releasedBooking, other.token, 'held');
    // The host keeps the third event without the deposit the card refused.
    const waived = await depositUntil(waivedBooking, traveller.token, 'requested');
    expect(waived.holdOn).toBe(day(29));

    await at(24);
    await depositUntil(releasedBooking, other.token, 'released');
    const hold = holds.find(found => found.reference === `deposit:${releasedBooking}`)!;
    expect(released).toContain(hold.id);
    expect(
      await act(
        'POST',
        `/bookings/${releasedBooking}/damage-claims`,
        { amount: 100, description: 'A chair' },
        host.token,
      ),
    ).toMatchObject({ error: 'NoDepositHeld' });

    // The card the traveller now has is refused in turn.
    declined.add(anotherCard);
    await at(29);
    await depositUntil(waivedBooking, traveller.token, 'hold-failed');
    expect(await command('POST', `/bookings/${waivedBooking}/deposit/waive`, undefined, traveller.token)).toMatchObject(
      {
        error: 'NotAllowed',
      },
    );
    expect(await command('POST', `/bookings/${waivedBooking}/deposit/waive`, undefined, host.token)).toMatchObject({
      status: 'SUCCESS',
      result: { status: 'waived' },
    });
  });
});

/** A second venue, its host reading French, asked for by two renters: the pairs this feature crosses, each found by its own id. */
let secondHost: Person;
let stranger: Person;
let renter: Person;
let refusedRenter: Person;
let barn: string;
/** Held the day before, from day 40 to day 41: the damage claimed on it reads its stay through Booking. */
let barnBooking: string;
/** Refused on its card the day before, from day 42 to day 43: both sides are told, the host in French. */
let refusedBooking: string;

/** A request for the barn: quoted for its people and its sleepers, asked for a birthday, with a message. */
async function askBarn(by: Person, from: number, to: number): Promise<string> {
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId: barn, checkIn: day(from), checkOut: day(to), guests: 50, sleepers: 2 },
    by.token,
  );
  expect(quoted.status).toBe('SUCCESS');
  const asked = await command(
    'POST',
    '/bookings',
    { quoteId: quoted.result!.id, eventType: 'birthday', introduction: 'A fiftieth birthday, two of us sleep there.' },
    by.token,
  );
  expect(asked.status).toBe('SUCCESS');
  return asked.result!.id;
}

describe('Accounts → Listings', () => {
  it('makes a listing an event venue for the host account that drafted it, and for no other account', async () => {
    secondHost = await account('event-venues-second-host@example.com', ['host']);
    stranger = await account('event-venues-stranger@example.com', ['host']);
    renter = await account('event-venues-renter@example.com', ['traveller']);
    refusedRenter = await account('event-venues-refused-renter@example.com', ['traveller']);
    expect((await command('PUT', '/accounts/me/language', { language: 'fr' }, secondHost.token)).status).toBe(
      'SUCCESS',
    );

    barn = (
      await command(
        'POST',
        '/listings',
        {
          title: 'The barn',
          city: CITY,
          capacity: 4,
          nightlyPrice: 30000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        secondHost.token,
      )
    ).result!.id;
    const settings = { venue: true, attendees: 80, sleeps: 4, eventTypes: ['seminar', 'birthday'], deposit: 30000 };
    expect(await command('PUT', `/listings/${barn}/event-venue`, settings, stranger.token)).toMatchObject({
      status: 'ERROR',
    });
    expect((await command('PUT', `/listings/${barn}/event-venue`, settings, secondHost.token)).status).toBe('SUCCESS');
    expect((await read(`/listings/${barn}`, secondHost.token)).body).toMatchObject({
      id: barn,
      hostId: secondHost.id,
      bookingMode: 'request',
      eventVenue: { attendees: 80, sleeps: 4, eventTypes: ['birthday', 'seminar'], deposit: 30000 },
    });
    expect((await command('POST', `/listings/${barn}/publish`, undefined, secondHost.token)).status).toBe('SUCCESS');
  });
});

describe('Booking → Notifications', () => {
  it('tells the host of the request for an event and the renter of its acceptance, about the very booking', async () => {
    await verifyCard(renter);
    declined.add(await verifyCard(refusedRenter));
    barnBooking = await askBarn(renter, 40, 41);
    refusedBooking = await askBarn(refusedRenter, 42, 43);
    expect((await read(`/bookings/${barnBooking}`, renter.token)).body).toMatchObject({
      status: 'requested',
      event: { type: 'birthday', attendees: 50, sleepers: 2, deposit: 30000 },
    });

    await waitFor(
      async () => offers.filter(offer => offer.kind === 'booking-requested' && offer.bookingId === barnBooking),
      found => found.some(offer => offer.hostId === secondHost.id && offer.lang === 'fr'),
    );
    for (const bookingId of [barnBooking, refusedBooking]) {
      expect((await command('POST', `/bookings/${bookingId}/accept`, undefined, secondHost.token)).status).toBe(
        'SUCCESS',
      );
      expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, secondHost.token)).status).toBe(
        'SUCCESS',
      );
    }
    await waitFor(
      async () => offers.filter(offer => offer.kind === 'booking-accepted' && offer.bookingId === barnBooking),
      found => found.some(offer => Object.values(offer).includes(renter.id)),
    );
  });
});

describe('Accounts → Payments', () => {
  it('lets the renter and the host account of the venue read the deposit the booking asked for, and no other host', async () => {
    const asked = await depositUntil(barnBooking, renter.token, 'requested');
    expect(asked).toMatchObject({ bookingId: barnBooking, amount: 30000, holdOn: day(39), releaseOn: day(44) });
    expect((await read(`/bookings/${barnBooking}/deposit`, secondHost.token)).body).toMatchObject({
      bookingId: barnBooking,
    });
    expect((await read(`/bookings/${barnBooking}/deposit`, stranger.token)).status).toBe(404);
  });
});

describe('Booking → Support', () => {
  it("opens the host's damage claim on the very stay Booking answers, and refuses it to the renter and to another host", async () => {
    await at(39);
    await depositUntil(barnBooking, renter.token, 'held');
    const claim = { amount: 10000, description: 'A door off its hinges' };
    expect(await act('POST', `/bookings/${barnBooking}/damage-claims`, claim, renter.token)).toMatchObject({
      error: 'NotAllowed',
    });
    expect(await act('POST', `/bookings/${barnBooking}/damage-claims`, claim, stranger.token)).toMatchObject({
      status: 'ERROR',
    });
    const opened = await act('POST', `/bookings/${barnBooking}/damage-claims`, claim, secondHost.token);
    expect(opened.status).toBe('SUCCESS');
    expect((await read(`/claims/${opened.result!.id}`, secondHost.token)).body).toMatchObject({
      id: opened.result!.id,
      bookingId: barnBooking,
      kind: 'damage',
      openedBy: 'host',
      amount: 10000,
    });
  });
});

describe('Listings → Payments', () => {
  it('lets the host of the venue keep the event without the deposit the card refused, and no other host', async () => {
    await at(41);
    await depositUntil(refusedBooking, refusedRenter.token, 'hold-failed');
    expect(await command('POST', `/bookings/${refusedBooking}/deposit/waive`, undefined, stranger.token)).toMatchObject(
      { status: 'ERROR' },
    );
    // The host asks for it on their approval (ADR 100), bound to the deposit as it reads it: granted on the page, the waiver runs.
    const { digest } = await deposit(refusedBooking, secondHost.token);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    const asked = await request(
      'POST',
      '/accounts/me/approvals',
      {
        operation: 'WaiveDeposit',
        intentionId: refusedBooking,
        digest,
        // Akoste's clock is 41 days ahead here: the approval expires half an hour after its now.
        expiresAt: new Date(Date.now() + 41 * 86_400_000 + 1800_000).toISOString(),
      },
      secondHost.token,
    );
    expect(asked.status).toBe(201);
    const approvalId = ((await asked.json()) as { id: string }).id;
    expect(
      (await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, secondHost.token)).status,
    ).toBe('SUCCESS');
    await waitFor(
      async () => (await read<{ status: string }>(`/accounts/me/approvals/${approvalId}`, secondHost.token)).body,
      approval => approval.status === 'executed',
    );
    expect(await deposit(refusedBooking, secondHost.token)).toMatchObject({
      bookingId: refusedBooking,
      status: 'waived',
    });
    // The deposit moved: its digest is another, and an approval bound to the earlier one would be void.
    expect((await deposit(refusedBooking, secondHost.token)).digest).not.toBe(digest);
  });
});

describe('Accounts → Notifications', () => {
  it('tells each side of a refused hold in the language their account reads', async () => {
    const told = await waitFor(
      async () => offers.filter(offer => offer.kind === 'deposit-hold-failed' && offer.bookingId === refusedBooking),
      found => found.length >= 2,
    );
    expect(told.find(offer => offer.accountId === secondHost.id)).toMatchObject({ side: 'host', lang: 'fr' });
    expect(told.find(offer => offer.accountId === refusedRenter.id)).toMatchObject({ side: 'traveller' });
  });
});

describe('Booking → Moderation', () => {
  it('counts the accepted events the renter cancels, and flags the account the requests answered', async () => {
    for (let n = 0; n < 4; n++) {
      const bookingId = await askBarn(renter, 50 + n * 4, 51 + n * 4);
      expect((await command('POST', `/bookings/${bookingId}/accept`, undefined, secondHost.token)).status).toBe(
        'SUCCESS',
      );
      expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, renter.token)).status).toBe('SUCCESS');
    }
    const flagged = await waitFor(
      async () => (await read<{ accountId: string; kind: string }[]>('/admin/flags', admin.token)).body,
      flags => flags.some(flag => flag.accountId === renter.id),
    );
    expect(flagged.filter(flag => flag.accountId === renter.id)).toMatchObject([
      { accountId: renter.id, kind: 'many-cancellations' },
    ]);
  });
});
