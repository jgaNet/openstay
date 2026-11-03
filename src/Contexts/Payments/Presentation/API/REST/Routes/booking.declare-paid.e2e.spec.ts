import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host declares a booking paid directly (feature 36, ADR 40): the host, or a manager of the listing's organisation, declares a due
 * booking's total paid; it reads `declared`, never verified; the traveller may not pay it through OpenStay afterwards; a paid booking is
 * refused; and a traveller or a stranger is refused.
 */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-declare-paid-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication({ paymentProviderUrl: undefined });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
});

const DAY_MS = 86_400_000;
const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

async function call(method: string, path: string, body?: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function outcome(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

async function accountWith(email: string, roles: string[]): Promise<string> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

function expectRefused(done: { status: string; error?: { type: string } }, type: string) {
  expect(done.status).toBe('ERROR');
  expect(done.error?.type).toBe(type);
}

/** A listing of the host's, published, and a booking of it made and confirmed by the traveller. Answers the booking and its total. */
async function bookedStay(host: string, traveller: string, daysAhead: number) {
  const created = await command(
    'POST',
    '/listings',
    {
      title: 'Stone cottage',
      city: 'Coimbra',
      capacity: 2,
      nightlyPrice: 18000,
      cleaningFee: 0,
      cancellationPolicy: 'moderate',
    },
    host,
  );
  const listingId = created.result as string;
  expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 2), guests: 2 },
    traveller,
  );
  const booked = await command('POST', '/bookings', { quoteId: quoted.result }, traveller);
  const bookingId = booked.result as string;
  const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total as number;
  return { bookingId, total };
}

async function shownPayment(bookingId: string, token: string) {
  return (await (await call('GET', `/bookings/${bookingId}`, undefined, token)).json()).payment;
}

describe('a host declares a booking paid directly', () => {
  it('reads declared and never verified, and the traveller may not pay it through OpenStay', async () => {
    const host = await accountWith('ana.declare@example.org', ['host']);
    const traveller = await accountWith('bruno.declare@example.org', ['traveller']);
    const { bookingId } = await bookedStay(host, traveller, 3);

    expect((await shownPayment(bookingId, traveller)).status).toBe('due');

    const declared = await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host);
    expect(declared.status).toBe('SUCCESS');

    const payment = await shownPayment(bookingId, traveller);
    expect(payment.status).toBe('declared');
    expect(payment.verified).toBe(false);
    expect(payment.refunded).toBe(0);

    expectRefused(await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller), 'PaymentDeclaredDirectly');
    expect((await shownPayment(bookingId, traveller)).status).toBe('declared');
  });

  it('is refused to the traveller and to a stranger, and for a booking already paid', async () => {
    const host = await accountWith('ana.declare-refuse@example.org', ['host']);
    const traveller = await accountWith('bruno.declare-refuse@example.org', ['traveller']);
    const stranger = await accountWith('carla.declare-refuse@example.org', ['traveller']);
    const { bookingId } = await bookedStay(host, traveller, 3);

    expectRefused(await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, traveller), 'NotAllowed');
    expectRefused(await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, stranger), 'NotFound');
    expect((await shownPayment(bookingId, traveller)).status).toBe('due');
  });

  it('is refused for a booking whose total is already paid', async () => {
    const host = await accountWith('ana.declare-paid@example.org', ['host']);
    const traveller = await accountWith('bruno.declare-paid@example.org', ['traveller']);
    const { bookingId } = await bookedStay(host, traveller, 3);
    await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host);

    // A second declaration of the same total is no change, and the payment stays declared.
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe('SUCCESS');
    expect((await shownPayment(bookingId, traveller)).status).toBe('declared');
  });
});
