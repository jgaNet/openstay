import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';
import { QuoteLine } from '../quotes/quotes';
import { refundableOf } from './cancellation';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

// Host lines: 36000 for the nights and 2501 for the cleaning, 38501 in all, an odd number of cents.
// Tourist tax: 3000 for two guests over three nights. Total: 41501.
const LINES: QuoteLine[] = [
  { label: 'Nights', for: 'host', amount: 36000 },
  { label: 'Cleaning fee', for: 'host', amount: 2501 },
  { label: 'Tourist tax', for: 'external', amount: 3000 },
  { label: 'Platform share', for: 'platform', amount: 0 },
];
const HOST_LINES = 38501;
const TAX = 3000;
const HALF_OF_HOST_LINES = 19250;
const TOTAL = 41501;

describe('what a cancellation owes back', () => {
  const owed = (by: 'traveller' | 'host', policy: 'flexible' | 'moderate' | 'strict', daysBeforeCheckIn: number) =>
    refundableOf({ lines: LINES, policy, by, daysBeforeCheckIn });

  it('returns everything when the host cancels, whatever the policy and the days', () => {
    for (const policy of ['flexible', 'moderate', 'strict'] as const) {
      for (const days of [-3, 0, 1, 7]) {
        expect(owed('host', policy, days)).toBe(TOTAL);
      }
    }
  });

  it.each([
    ['flexible', 1, TOTAL],
    ['flexible', 0, TAX],
    ['flexible', -2, TAX],
    ['moderate', 5, TOTAL],
    ['moderate', 4, TAX + HALF_OF_HOST_LINES],
    ['moderate', 1, TAX + HALF_OF_HOST_LINES],
    ['moderate', 0, TAX],
    ['strict', 7, TAX + HALF_OF_HOST_LINES],
    ['strict', 6, TAX],
    ['strict', 0, TAX],
  ] as const)('a traveller cancelling a %s stay %i days before check-in is owed %i', (policy, days, amount) => {
    expect(owed('traveller', policy, days)).toBe(amount);
  });

  it('always owes back the tourist tax in full, and never more than the total', () => {
    for (const policy of ['flexible', 'moderate', 'strict'] as const) {
      for (const days of [-1, 0, 1, 5, 7, 30]) {
        const amount = owed('traveller', policy, days);
        expect(amount).toBeGreaterThanOrEqual(TAX);
        expect(amount).toBeLessThanOrEqual(TOTAL);
      }
    }
  });

  it('rounds a half of the host’s lines down to the cent', () => {
    expect(HOST_LINES / 2).toBe(19250.5);
    expect(owed('traveller', 'strict', 7) - TAX).toBe(19250);
  });
});

describe('cancelling a booking', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-cancellation-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const sent: Record<string, string> = {};
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  const DAY_MS = 86_400_000;
  /** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
  const daysFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `cancel${++accountCount}@example.com`;
    expect((await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } })).status).toBe(
      201,
    );
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  const description = (policy: string) => ({
    title: 'Harbour loft',
    city: 'Lisbon',
    capacity: 4,
    nightlyPrice: 12000,
    cleaningFee: 2501,
    cancellationPolicy: policy,
  });

  /**
   * Creates and publishes a listing for `token` under `policy`, with a tourist tax of 500 cents per guest and
   * night, and in `mode`. Returns its id.
   */
  async function listingIn(token: string, policy: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: description(policy) });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    expect(
      (await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: 500 } })).status,
    ).toBe(200);
    return id;
  }

  /** A stay of three nights for two guests, starting `startsIn` days from today. */
  const stay = (listingId: string, startsIn: number) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + 3),
    guests: 2,
  });

  /** Books a stay for `token` and returns the booking's id, which must be given (201). */
  async function bookedStay(token: string, listingId: string, startsIn: number): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body: stay(listingId, startsIn) });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  it('cancels a stay for its traveller, who is owed the whole of it when the stay is a week away on a flexible listing', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const listingId = await listingIn(hostToken, 'flexible');
    const id = await bookedStay(travellerToken, listingId, 7);

    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: travellerToken });

    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      id,
      status: 'cancelled',
      cancellation: { by: 'traveller', refundable: TOTAL },
      refund: { amount: TOTAL, status: 'owed' },
    });
    expect(Date.parse(cancelled.body.cancellation.at)).not.toBeNaN();
    const read = await request('GET', `/bookings/${id}`, { token: travellerToken });
    expect(read.body).toMatchObject({
      status: 'cancelled',
      cancellation: cancelled.body.cancellation,
      refund: { amount: TOTAL, status: 'owed' },
    });
  });

  it.each([
    ['a moderate stay three days away', 'moderate', 3, TAX + HALF_OF_HOST_LINES],
    ['a moderate stay five days away', 'moderate', 5, TOTAL],
    ['a moderate stay on its check-in day', 'moderate', 0, TAX],
    ['a strict stay seven days away', 'strict', 7, TAX + HALF_OF_HOST_LINES],
    ['a strict stay six days away', 'strict', 6, TAX],
    ['a flexible stay on its check-in day', 'flexible', 0, TAX],
  ])('%s: the traveller is owed %i back as the policy says', async (_, policy, startsIn, amount) => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const listingId = await listingIn(hostToken, policy);
    const id = await bookedStay(travellerToken, listingId, startsIn);

    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: travellerToken });

    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refund).toEqual({ amount, status: 'owed' });
    expect(cancelled.body.cancellation).toMatchObject({ by: 'traveller', refundable: amount });
  });

  it('owes everything back when the host cancels, whatever the policy, and says the host cancelled it', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const listingId = await listingIn(hostToken, 'strict');
    const id = await bookedStay(travellerToken, listingId, 0);

    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: hostToken });

    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      cancellation: { by: 'host', refundable: TOTAL },
      refund: { amount: TOTAL, status: 'owed' },
    });
  });

  it('keeps the policy the booking was made under when the host changes the listing’s policy afterwards', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const listingId = await listingIn(hostToken, 'flexible');
    const id = await bookedStay(travellerToken, listingId, 3);

    const changed = await request('PUT', `/listings/${listingId}`, {
      token: hostToken,
      body: description('strict'),
    });
    expect(changed.body.cancellationPolicy).toBe('strict');
    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: travellerToken });

    expect(cancelled.body.refund).toEqual({ amount: TOTAL, status: 'owed' });
  });

  it('frees the nights of a cancelled stay, so another traveller can book them', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const nextTravellerToken = await traveller();
    const listingId = await listingIn(hostToken, 'flexible');
    const id = await bookedStay(travellerToken, listingId, 10);

    const blocked = await request('POST', '/quotes', { token: nextTravellerToken, body: stay(listingId, 10) });
    expect(blocked.status).toBe(409);

    expect((await request('POST', `/bookings/${id}/cancel`, { token: travellerToken })).status).toBe(200);

    const asked = await request('POST', '/quotes', { token: nextTravellerToken, body: stay(listingId, 10) });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: nextTravellerToken, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
  });

  it('refuses a booking that is not confirmed, and a booking cancelled already, with 409', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const requestMode = await listingIn(hostToken, 'flexible', 'request');
    const asked = await request('POST', '/quotes', { token: travellerToken, body: stay(requestMode, 10) });
    const waiting = await request('POST', '/bookings', { token: travellerToken, body: { quoteId: asked.body.id } });
    const waitingId = waiting.body.id as string;

    const whileRequested = await request('POST', `/bookings/${waitingId}/cancel`, { token: travellerToken });
    expect(whileRequested.status).toBe(409);
    expect((await request('POST', `/bookings/${waitingId}/decline`, { token: hostToken })).status).toBe(200);
    const afterDeclined = await request('POST', `/bookings/${waitingId}/cancel`, { token: travellerToken });
    expect(afterDeclined.status).toBe(409);

    const instantListing = await listingIn(hostToken, 'flexible');
    const id = await bookedStay(travellerToken, instantListing, 10);
    const first = await request('POST', `/bookings/${id}/cancel`, { token: travellerToken });
    expect(first.status).toBe(200);
    const again = await request('POST', `/bookings/${id}/cancel`, { token: hostToken });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('the booking is already cancelled');
    expect((await request('GET', `/bookings/${id}`, { token: travellerToken })).body).toMatchObject({
      cancellation: first.body.cancellation,
      refund: first.body.refund,
    });
  });

  it('refuses the cancellation of someone who cannot see the booking with 404, and anyone not signed in with 401', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const otherTraveller = await traveller();
    const otherHost = await host();
    const listingId = await listingIn(hostToken, 'flexible');
    const id = await bookedStay(travellerToken, listingId, 10);

    expect((await request('POST', `/bookings/${id}/cancel`, { token: otherTraveller })).status).toBe(404);
    expect((await request('POST', `/bookings/${id}/cancel`, { token: otherHost })).status).toBe(404);
    expect((await request('POST', `/bookings/${id}/cancel`)).status).toBe(401);
    expect((await request('GET', `/bookings/${id}`, { token: travellerToken })).body.status).toBe('confirmed');
  });

  it('leaves a booking that is not cancelled without a cancellation or a refund', async () => {
    await start();
    const hostToken = await host();
    const travellerToken = await traveller();
    const listingId = await listingIn(hostToken, 'flexible');
    const id = await bookedStay(travellerToken, listingId, 10);

    const read = await request('GET', `/bookings/${id}`, { token: travellerToken });

    expect(read.body.status).toBe('confirmed');
    expect(read.body).not.toHaveProperty('cancellation');
    expect(read.body).not.toHaveProperty('refund');
  });
});
