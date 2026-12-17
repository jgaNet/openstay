import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A booking's payment deadline is told to both sides (the payment-deadline storm): the host hears the stay is booked and awaits its
 * payment, the traveller is reminded before the deadline, and the host hears it lapsed once it was not paid. The application runs with
 * a payment time of four seconds, a reminder three seconds before, and a sweep every second; the emails go nowhere.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    paymentTtlSeconds: 4,
    paymentReminderSeconds: 3,
    jobsIntervalSeconds: 1,
    mailFrom: 'Akoste <akoste@exostic.test>',
    mailer: async () => {},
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

type Booking = {
  status: string;
  total: number;
  payment: { status: string; amount: number; fee: number; dueBy?: string } | null;
};
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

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

describe('A payment deadline is told to the host and the traveller', () => {
  it('tells the host the stay awaits its payment, reminds the traveller, and tells the host it lapsed', async () => {
    const host = await account('host-deadline-1@example.com', ['host']);
    const traveller = await account('traveller-deadline-1@example.com', ['traveller']);
    const id = await instantListing(host);

    const booked = await bookStay(traveller, id, '2027-08-02', '2027-08-05');
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id as string;

    expect(await until(host, 'booking-confirmed')).toMatchObject({
      title: 'New booking – awaiting payment',
      body: expect.stringMatching(
        /^A stay was just booked at your place; it is not paid yet\. The traveller has until .+ \(.+\) to pay for it\.$/,
      ),
    });

    expect(await until(traveller, 'payment-reminder')).toMatchObject({
      title: 'Pay for your stay',
      body: expect.stringMatching(/left to pay for your booking, or it lapses\.$/),
      url: `/en/bookings/#${bookingId}`,
    });

    expect(await until(host, 'booking-lapsed')).toMatchObject({
      kind: 'booking-lapsed',
      title: 'Booking lapsed',
      body: 'The traveller did not pay in time: the booking lapsed and its nights are free again.',
      url: `/en/host-bookings/#${bookingId}`,
      unread: true,
    });
    expect((await readBooking(bookingId, traveller)).status).toBe('lapsed');
    // One of each, however many runs of the sweep came after.
    expect((await inbox(host)).filter(each => each.kind === 'booking-lapsed')).toHaveLength(1);
    expect((await inbox(traveller)).filter(each => each.kind === 'payment-reminder')).toHaveLength(1);
  }, 30000);

  it('reminds nobody of a stay that is paid before its deadline', async () => {
    const host = await account('host-deadline-2@example.com', ['host']);
    const traveller = await account('traveller-deadline-2@example.com', ['traveller']);
    const id = await instantListing(host);
    const bookingId = (await bookStay(traveller, id, '2027-09-02', '2027-09-05')).result!.id as string;
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe('SUCCESS');

    await new Promise(resolve => setTimeout(resolve, 5000));
    expect((await readBooking(bookingId, traveller)).status).toBe('confirmed');
    expect((await inbox(traveller)).map(each => each.kind)).not.toContain('payment-reminder');
    expect((await inbox(host)).map(each => each.kind)).not.toContain('booking-lapsed');
  }, 30000);
});
