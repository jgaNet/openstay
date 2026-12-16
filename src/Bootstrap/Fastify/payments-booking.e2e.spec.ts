import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Payments → Booking (feature 73, ADR 76): a traveller sends a proof of a direct transfer for a booking whose payment is due. Payments
 * makes the proof, answers its id, and Booking shows it on the booking's payment. The thing is found by the id the proof request answered.
 */
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const ADMIN = 'payments-booking-admin@example.com';
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(64)]);

let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    clockOffsetDays: 0,
    paymentTtlSeconds: YEAR_SECONDS,
    adminEmails: ADMIN,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string, raw?: Buffer, query = '') =>
  fetch(`${api}${path}${query}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(raw !== undefined ? { 'content-type': 'application/octet-stream' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: raw !== undefined ? new Uint8Array(raw) : body !== undefined ? JSON.stringify(body) : undefined,
  });

type Person = { token: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  const { operationId } = (await accepted.json()) as { operationId: string };
  await settle(operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token };
}

async function settle(operationId: string, token?: string): Promise<string> {
  let last = '';
  for (let attempt = 0; attempt < 500; attempt++) {
    const record = (await (await request('GET', `/operations/${operationId}`, undefined, token)).json()) as {
      status: string;
      result?: { id: string };
      error?: string;
    };
    last = JSON.stringify(record);
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') {
      if (record.status !== 'SUCCESS') throw new Error(`operation ended ${record.status} ${record.error ?? ''}`);
      return record.result ? record.result.id : '';
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`The operation never ended: ${last}`);
}

/** A command answered 202 whose operation succeeds: its result's id, '' when it made none. */
async function commandAccepted(method: string, path: string, body: unknown, token: string): Promise<string> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settle(((await accepted.json()) as { operationId: string }).operationId, token);
}

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('Payments → Booking', () => {
  it('a transfer proof sent to Payments is the one Booking shows on the booking, found by the id the proof answered', async () => {
    const host = await account('pb-host@example.com', ['host']);
    const traveller = await account('pb-traveller@example.com', ['traveller']);

    await commandAccepted(
      'PUT',
      '/hosts/me/bank-details',
      { iban: 'PT50000201231234567890154', holder: 'Host', password: 'a-long-password' },
      host.token,
    );

    const listingId = await commandAccepted(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host.token,
    );
    await commandAccepted('POST', `/listings/${listingId}/publish`, undefined, host.token);
    // A proof is taken on a listing an administrator verified and on no other (ADR 107).
    const admin = await account(ADMIN, ['traveller']);
    expect(
      (await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin.token)).status,
    ).toBe(200);
    const quoteId = await commandAccepted(
      'POST',
      '/quotes',
      { listingId, checkIn: day(1), checkOut: day(3), guests: 2 },
      traveller.token,
    );
    const bookingId = await commandAccepted('POST', '/bookings', { quoteId }, traveller.token);

    // The thing is made in Payments, through its API; the id that request answers is the one Booking must show.
    const sent = await request(
      'POST',
      `/bookings/${bookingId}/transfer-proof`,
      undefined,
      traveller.token,
      PNG,
      '?name=transfer.png',
    );
    expect(sent.status).toBe(201);
    const proof = (await sent.json()) as { id: string; type: string; size: number };
    expect(proof.id).toEqual(expect.any(String));

    // Booking shows the proof on the booking's payment, the same id.
    let shown: { payment?: { transfer?: { proof: { id: string } } | null } | null } = {};
    for (let attempt = 0; attempt < 200; attempt++) {
      shown = (await (
        await request('GET', `/bookings/${bookingId}`, undefined, traveller.token)
      ).json()) as typeof shown;
      if (shown.payment?.transfer?.proof.id === proof.id) break;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    expect(shown.payment?.transfer?.proof.id).toBe(proof.id);
  });
});
