import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A proof of a direct transfer holds the lapse while the host side checks it (feature 73). Payments keeps the proof and announces it;
 * Booking holds the booking's lapse on TransferProofSent and resumes it on TransferContested, under the booking's original deadline,
 * and shows the proof on the booking's payment by the id Payments answered. The application runs with a payment time of four seconds
 * and a sweep every second, so a booking whose deadline passed lapses at once unless a proof holds it. A proof is taken on a listing an
 * administrator verified and on no other (ADR 107): the listings here are verified before they are booked.
 */
const ADMIN = 'booking-transfer-proof-admin@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    paymentTtlSeconds: 4,
    jobsIntervalSeconds: 1,
    adminEmails: ADMIN,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

type Settled = { status: string; result?: Record<string, unknown>; error?: unknown };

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
  const admin = await account(ADMIN, ['traveller']);
  expect((await request('POST', `/admin/listings/${id}/verify`, { note: 'Checked' }, admin)).status).toBe(200);
  return id;
}

async function bookStay(traveller: string, id: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller)).result!
    .id as string;
  const booked = await command('POST', '/bookings', { quoteId }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return booked.result!.id as string;
}

/** A PDF as its first bytes say it is one. */
const PDF = new TextEncoder().encode('%PDF-1.4\n% a proof of transfer\n%%EOF\n');

/** Sends the proof as the traveller, as Payments answers it: the proof's id, type and size. */
async function sendProof(bookingId: string, traveller: string): Promise<{ id: string; type: string; size: number }> {
  const accepted = await fetch(`${api}/bookings/${bookingId}/transfer-proof?name=transfer.pdf`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${traveller}` },
    body: PDF,
  });
  expect(accepted.status).toBe(201);
  return (await accepted.json()) as { id: string; type: string; size: number };
}

type Transfer = {
  status: string;
  proof: { id: string; name: string; type: string; size: number };
  at: string;
};
type Booking = {
  status: string;
  payment: { status: string; verified: boolean; dueBy?: string; transfer: Transfer | null } | null;
};
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function readUntil(bookingId: string, token: string, done: (booking: Booking) => boolean): Promise<Booking> {
  let booking = await readBooking(bookingId, token);
  for (let attempt = 0; attempt < 400 && !done(booking); attempt++) {
    await pause(20);
    booking = await readBooking(bookingId, token);
  }
  return booking;
}

describe('Payments → Booking', () => {
  it("shows the proof Payments made on the booking's payment, by the id it answered, and holds the lapse", async () => {
    const host = await account('host-proof-1@example.com', ['host']);
    const traveller = await account('traveller-proof-1@example.com', ['traveller']);
    const bookingId = await bookStay(traveller, await instantListing(host), '2027-07-02', '2027-07-05');
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'due', transfer: null });

    const proof = await sendProof(bookingId, traveller);
    expect(proof).toEqual({ id: proof.id, type: 'application/pdf', size: PDF.byteLength });

    const held = await readUntil(bookingId, traveller, booking => booking.payment?.transfer !== null);
    expect(held.payment!.transfer).toEqual({
      status: 'proof-sent',
      proof: { id: proof.id, name: 'transfer.pdf', type: 'application/pdf', size: PDF.byteLength },
      at: held.payment!.transfer!.at,
    });
    expect(new Date(held.payment!.transfer!.at).toISOString()).toBe(held.payment!.transfer!.at);

    // Past its deadline, and past a few sweeps, the booking is still confirmed: the proof holds the lapse.
    await pause(Math.max(0, new Date(held.payment!.dueBy as string).getTime() - Date.now()) + 2500);
    const still = await readBooking(bookingId, traveller);
    expect(still.status).toBe('confirmed');
    expect(still.payment).toMatchObject({ status: 'due', verified: false, dueBy: held.payment!.dueBy });
  }, 30000);

  it('lapses at the next sweep under its original deadline once the host contests the proof', async () => {
    const host = await account('host-proof-2@example.com', ['host']);
    const traveller = await account('traveller-proof-2@example.com', ['traveller']);
    const bookingId = await bookStay(traveller, await instantListing(host), '2027-08-02', '2027-08-05');
    const proof = await sendProof(bookingId, traveller);
    const held = await readUntil(bookingId, traveller, booking => booking.payment?.transfer !== null);
    const dueBy = held.payment!.dueBy as string;

    await pause(Math.max(0, new Date(dueBy).getTime() - Date.now()) + 1500);
    expect((await readBooking(bookingId, traveller)).status).toBe('confirmed');

    const contested = await command(
      'POST',
      `/bookings/${bookingId}/transfer/contest`,
      { reason: 'Nothing came in' },
      host,
    );
    expect(contested.status).toBe('SUCCESS');

    const lapsed = await readUntil(bookingId, traveller, booking => booking.status === 'lapsed');
    expect(lapsed.status).toBe('lapsed');
    expect(lapsed.payment).toMatchObject({ status: 'due', dueBy, verified: false });
    expect(lapsed.payment!.transfer).toMatchObject({ status: 'contested', proof: { id: proof.id } });
    const history = (await (await request('GET', `/bookings/${bookingId}/history`, undefined, traveller)).json()) as {
      status: string;
      by: string | null;
      at: string;
    }[];
    expect(history.at(-1)).toEqual({ status: 'lapsed', by: null, at: dueBy });
  }, 30000);

  it('never lapses once the host confirms the proof, declared and never verified', async () => {
    const host = await account('host-proof-3@example.com', ['host']);
    const traveller = await account('traveller-proof-3@example.com', ['traveller']);
    const bookingId = await bookStay(traveller, await instantListing(host), '2027-09-02', '2027-09-05');
    const proof = await sendProof(bookingId, traveller);
    await readUntil(bookingId, traveller, booking => booking.payment?.transfer !== null);

    const confirmed = await command('POST', `/bookings/${bookingId}/transfer/confirm`, undefined, host);
    expect(confirmed.status).toBe('SUCCESS');

    const declared = await readUntil(bookingId, traveller, booking => booking.payment?.status === 'declared');
    expect(declared.payment).toMatchObject({
      status: 'declared',
      verified: false,
      transfer: { status: 'confirmed-by-host', proof: { id: proof.id } },
    });
    await pause(Math.max(0, new Date(declared.payment!.dueBy as string).getTime() - Date.now()) + 2500);
    expect((await readBooking(bookingId, traveller)).status).toBe('confirmed');
  }, 30000);
});
