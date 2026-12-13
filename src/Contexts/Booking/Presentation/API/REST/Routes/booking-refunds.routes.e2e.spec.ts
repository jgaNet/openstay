import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Booking → Payments, over HTTP: Booking's cancellation of a booking reaches Payments, which finds the booking's payment by the id
 * Booking answered. A declared payment is never sent to the provider, so a cancellation of it owes nothing through the provider and
 * leaves the payment declared, not verified, and unrefunded. The booking is cancelled at Port Ouvert's time, CLOCK_OFFSET_DAYS ahead of
 * the machine's (request 57), and that is the time the cancellation carries.
 */
const OFFSET_DAYS = 2;
const DAY_MS = 86_400_000;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ clockOffsetDays: OFFSET_DAYS });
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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

describe('Booking → Payments', () => {
  it("finds a cancelled, declared booking's payment by the booking id, owing nothing through the provider", async () => {
    const host = await account('booking-refunds-host@example.com', ['host']);
    const traveller = await account('booking-refunds-traveller@example.com', ['traveller']);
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
        },
        host,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);

    // Check-in in 2027: after today on any day these tests run on, so the host may cancel it.
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-05-02', checkOut: '2027-05-05', guests: 2 },
        traveller,
      )
    ).result!.id;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id;
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe('SUCCESS');

    const before = Date.now();
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, host)).status).toBe('SUCCESS');
    const after = Date.now();

    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
      status: string;
      total: number;
      currency: string;
      cancellation: { refundable: number; at: string };
    };
    expect(booking).toMatchObject({
      status: 'cancelled',
      currency: 'EUR',
      cancellation: { refundable: booking.total },
    });
    const cancelledAt = Date.parse(booking.cancellation.at);
    expect(cancelledAt).toBeGreaterThanOrEqual(before + OFFSET_DAYS * DAY_MS);
    expect(cancelledAt).toBeLessThanOrEqual(after + OFFSET_DAYS * DAY_MS);

    // Payments heard of the cancellation: the payment of the booking is still declared, and nothing is owed back through it.
    await new Promise(resolve => setTimeout(resolve, 200));
    const refunds = (await (
      await request('GET', `/bookings/${bookingId}/refunds`, undefined, traveller)
    ).json()) as unknown[];
    expect(refunds).toEqual([]);
    const read = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
      payment: { status: string; verified: boolean; refunded: number } | null;
    };
    expect(read.payment).toMatchObject({ status: 'declared', verified: false, refunded: 0 });
  }, 20_000);
});
