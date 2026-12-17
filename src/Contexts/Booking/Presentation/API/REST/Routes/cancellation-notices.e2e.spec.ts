import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A cancelled stay is told to the party that did not cancel it (the cancellation-notices storm): the host hears the traveller cancelled,
 * and the traveller hears the host did, by email, push and in the inbox. The emails go nowhere.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ mailFrom: 'Akoste <akoste@exostic.test>', mailer: async () => {} });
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

type Settled = { status: string; result?: Record<string, unknown> };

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

async function instantListing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 2000,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id as string;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function bookStay(traveller: string, id: string, checkIn: string, checkOut: string): Promise<Settled> {
  const quoteId = (await command('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller)).result!
    .id as string;
  return command('POST', '/bookings', { quoteId }, traveller);
}

type Notification = { kind: string; title: string; body: string; url: string };
const inbox = async (token: string): Promise<Notification[]> =>
  (
    (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
      notifications: Notification[];
    }
  ).notifications;

async function until(token: string, kind: string): Promise<Notification> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const found = (await inbox(token)).find(each => each.kind === kind);
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`No ${kind} notification came`);
}

describe('A cancelled stay is told to the other party', () => {
  it('tells the host the traveller cancelled, and tells the traveller nothing of their own cancellation', async () => {
    const host = await account('host-cancel-notice-1@example.com', ['host']);
    const traveller = await account('traveller-cancel-notice-1@example.com', ['traveller']);
    const id = await instantListing(host);
    const booked = await bookStay(traveller, id, '2027-08-02', '2027-08-05');
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id as string;

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');

    const told = await until(host, 'host-booking-cancelled');
    expect(told.title).toBe('Stay cancelled');
    expect(told.body).toBe(
      'The traveller cancelled their stay from 2 August to 5 August 2027: its nights are free again.',
    );
    expect((await inbox(traveller)).map(each => each.kind)).not.toContain('booking-cancelled');
  });

  it('tells the traveller their host cancelled, and tells the host nothing of their own cancellation', async () => {
    const host = await account('host-cancel-notice-2@example.com', ['host']);
    const traveller = await account('traveller-cancel-notice-2@example.com', ['traveller']);
    const id = await instantListing(host);
    const bookingId = (await bookStay(traveller, id, '2027-09-02', '2027-09-04')).result!.id as string;

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, host)).status).toBe('SUCCESS');

    const told = await until(traveller, 'booking-cancelled');
    expect(told.body).toBe(
      'Your stay from 2 September to 4 September 2027 was cancelled by your host. What you paid will be refunded in full.',
    );
    expect(told.url).toBe(`/en/bookings/#${bookingId}`);
    expect((await inbox(host)).map(each => each.kind)).not.toContain('host-booking-cancelled');
  });
});
