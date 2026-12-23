import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A request withdrawn by its traveller before its host answered, over HTTP (the withdraw-a-request storm): the host is told in the
 * inbox (and by email, which goes nowhere here), by the booking id Booking answered, and the traveller is not; a trip that held the
 * request shows its stage no longer booked, as it now does for a request its host declined; and the host the traveller no longer asks
 * to stay with no longer reads their passport.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async () => {},
    dataTourismeApiKey: '',
    dataTourismeFilesUrl: '',
  });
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
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** A published listing that books on request. */
async function onRequest(host: string): Promise<string> {
  const body = {
    title: 'A place',
    city: 'Porto',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 2000,
    cancellationPolicy: 'flexible',
  };
  const id = (await command('POST', '/listings', body, host)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host);
  await command('PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host);
  return id;
}

async function requested(traveller: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!.id;
  const made = await command('POST', '/bookings', { quoteId }, traveller);
  expect(made.status).toBe('SUCCESS');
  return made.result!.id;
}

async function eventually<T>(read: () => Promise<T>, until: (value: T) => boolean): Promise<T> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const value = await read();
    if (until(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  return read();
}

type Notification = { kind: string; title: string; body: string; url: string };
const inbox = async (token: string): Promise<Notification[]> =>
  (
    (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
      notifications: Notification[];
    }
  ).notifications;

describe('Booking → Notifications', () => {
  it('tells the host a request was withdrawn, by the booking id Booking answered, and tells the traveller nothing', async () => {
    const host = await account('withdraw-notice-host@example.com', ['host']);
    const traveller = await account('withdraw-notice-traveller@example.com', ['traveller']);
    const bookingId = await requested(traveller, await onRequest(host), '2027-08-02', '2027-08-05');

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');

    const told = await eventually(
      () => inbox(host),
      notices => notices.some(each => each.kind === 'booking-withdrawn'),
    );
    const notice = told.find(each => each.kind === 'booking-withdrawn')!;
    expect(notice).toMatchObject({
      title: 'Request withdrawn',
      body: 'The traveller withdrew their request before you answered: its nights are free again.',
    });
    expect(notice.url).toBe(`/en/host-bookings/?from=2027-08-02&to=2027-08-05#${bookingId}`);
    expect((await inbox(traveller)).map(each => each.kind)).not.toContain('booking-cancelled');
  });
});

type TripView = { stages: { booking: { id: string; status: string | null; cancelled: boolean } | null }[] };
const tripOf = async (id: string, token: string) =>
  (await (await request('GET', `/trips/${id}`, undefined, token)).json()) as TripView;

describe('Booking → Trips', () => {
  /** A trip of one stage on the given nights, holding the request its traveller makes for them, under the id Booking answered. */
  async function tripHolding(traveller: string, listingId: string, checkIn: string, checkOut: string) {
    const tripId = (
      await command(
        'POST',
        '/trips',
        { name: 'Coast', stages: [{ place: { name: 'Porto' }, checkIn, checkOut }] },
        traveller,
      )
    ).result!.id;
    const bookingId = await requested(traveller, listingId, checkIn, checkOut);
    const held = await eventually(
      () => tripOf(tripId, traveller),
      trip => trip.stages[0].booking?.id === bookingId,
    );
    expect(held.stages[0].booking).toMatchObject({ id: bookingId, cancelled: false });
    return { tripId, bookingId };
  }

  it('shows the stage of a request its traveller withdrew no longer booked', async () => {
    const host = await account('withdraw-trip-host@example.com', ['host']);
    const traveller = await account('withdraw-trip-traveller@example.com', ['traveller']);
    const { tripId, bookingId } = await tripHolding(traveller, await onRequest(host), '2027-09-02', '2027-09-05');

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');

    const after = await eventually(
      () => tripOf(tripId, traveller),
      trip => trip.stages[0].booking?.cancelled === true,
    );
    expect(after.stages[0].booking).toMatchObject({ id: bookingId, cancelled: true });
  });

  it('shows the stage of a request its host declined no longer booked', async () => {
    const host = await account('decline-trip-host@example.com', ['host']);
    const traveller = await account('decline-trip-traveller@example.com', ['traveller']);
    const { tripId, bookingId } = await tripHolding(traveller, await onRequest(host), '2027-10-02', '2027-10-05');

    expect((await command('POST', `/bookings/${bookingId}/decline`, undefined, host)).status).toBe('SUCCESS');

    const after = await eventually(
      () => tripOf(tripId, traveller),
      trip => trip.stages[0].booking?.cancelled === true,
    );
    expect(after.stages[0].booking).toMatchObject({ id: bookingId, cancelled: true });
  });
});

describe('Booking → Accounts', () => {
  it('no longer shows the traveller’s passport to the host of a request they withdrew', async () => {
    const host = await account('withdraw-passport-host@example.com', ['host']);
    const traveller = await account('withdraw-passport-traveller@example.com', ['traveller']);
    const travellerId = ((await (await request('GET', '/accounts/me', undefined, traveller)).json()) as { id: string })
      .id;
    const bookingId = await requested(traveller, await onRequest(host), '2027-11-02', '2027-11-05');

    // A request waiting: its host reads the passport of the traveller who asked (ADR 145).
    expect((await request('GET', `/accounts/${travellerId}/passport`, undefined, host)).status).toBe(200);

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    expect((await request('GET', `/bookings/${bookingId}`, undefined, traveller)).status).toBe(200);
    expect((await request('GET', `/accounts/${travellerId}/passport`, undefined, host)).status).toBe(403);
  });
});
