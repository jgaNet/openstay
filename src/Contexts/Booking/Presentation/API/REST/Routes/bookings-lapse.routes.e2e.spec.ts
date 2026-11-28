import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * An unpaid booking lapses with nobody acting (ADR 34): its payment shows the time it is due by, and once that time has passed,
 * the booking reads as lapsed, its history says so by nobody, its nights are free again for another traveller, and it can no
 * longer be cancelled, changed or paid. The application runs with a payment time of two seconds and a sweep every second.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ paymentTtlSeconds: 2, jobsIntervalSeconds: 1 });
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

describe('An unpaid booking lapses', () => {
  it('shows when its payment is due, lapses past it with nobody acting, and frees its nights', async () => {
    const host = await account('host-lapse-1@example.com', ['host']);
    const traveller = await account('traveller-lapse-1@example.com', ['traveller']);
    const another = await account('another-lapse-1@example.com', ['traveller']);
    const id = await instantListing(host);

    const booked = await bookStay(traveller, id, '2027-07-02', '2027-07-05');
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result!.id as string;

    const confirmed = await readBooking(bookingId, traveller);
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.payment).toMatchObject({ status: 'due', amount: confirmed.total, fee: 0 });
    const dueBy = confirmed.payment!.dueBy as string;
    expect(new Date(dueBy).toISOString()).toBe(dueBy);

    let lapsed = await readBooking(bookingId, traveller);
    for (let attempt = 0; attempt < 400 && lapsed.status !== 'lapsed'; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      lapsed = await readBooking(bookingId, traveller);
    }
    expect(lapsed.status).toBe('lapsed');
    expect(lapsed.payment).toMatchObject({ status: 'due', dueBy });

    const history = (await (await request('GET', `/bookings/${bookingId}/history`, undefined, traveller)).json()) as {
      status: string;
      by: string | null;
      at: string;
    }[];
    expect(history.at(-1)).toEqual({ status: 'lapsed', by: null, at: dueBy });

    const cancelled = await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller);
    expect(cancelled.status).not.toBe('SUCCESS');
    const paid = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(paid.status).not.toBe('SUCCESS');

    const taken = await bookStay(another, id, '2027-07-02', '2027-07-05');
    expect(taken.status).toBe('SUCCESS');
  }, 30000);
});
