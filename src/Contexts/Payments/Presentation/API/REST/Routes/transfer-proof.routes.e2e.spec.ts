import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A traveller sends a proof of a direct transfer, which the host side confirms or contests (feature 73): the proof is answered and
 * downloaded byte for byte by the parties, a second one and a file of another type are refused, paying through the provider is
 * refused while it waits, confirming declares the payment, never verified, and contesting makes it due again. The application runs
 * against a fake of the provider, which takes every payment it is asked for. A proof is taken on a listing an administrator verified and
 * on no other (ADR 107): the bookings here are made on verified listings unless a test says otherwise.
 */
const PROVIDER_KEY = 'sk_test_transfer_proof';
const ADMIN = 'transfer-proof-admin@example.com';

let provider: Server;
let providerUrl: string;
let providerPayments: number;

beforeAll(async () => {
  providerPayments = 0;
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw) as { amount: number; reference: string };
      providerPayments += 1;
      const id = `pay_${providerPayments}`;
      response.writeHead(201, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          id,
          amount: body.amount,
          reference: body.reference,
          status: 'requires_payment',
          payUrl: `https://provider.test/pay/${id}`,
        }),
      );
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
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

type Settled = { status: string; error?: string; result?: Record<string, unknown> };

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

const sendProof = (bookingId: string, name: string, bytes: Uint8Array, token?: string) =>
  fetch(`${api}/bookings/${bookingId}/transfer-proof?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: Buffer.from(bytes),
  });
const download = (bookingId: string, token?: string) =>
  fetch(`${api}/bookings/${bookingId}/transfer-proof`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

type Booking = { status: string; payment: { status: string; verified: boolean } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

/** A due booking on a published listing, verified by an administrator unless `verified` is false (ADR 107). */
async function dueBooking(tag: string, verified = true) {
  const host = await account(`host-${tag}@example.com`, ['host']);
  const traveller = await account(`traveller-${tag}@example.com`, ['traveller']);
  const stranger = await account(`stranger-${tag}@example.com`, ['traveller']);
  const listingId = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A house by the river',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 9000,
        cleaningFee: 1000,
        cancellationPolicy: 'flexible',
      },
      host,
    )
  ).result!.id as string;
  await command('POST', `/listings/${listingId}/publish`, undefined, host);
  if (verified) {
    const admin = await account(ADMIN, ['traveller']);
    expect((await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin)).status).toBe(200);
  }
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn: '2027-09-02', checkOut: '2027-09-04', guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'due' });
  return { host, traveller, stranger, bookingId, listingId };
}

describe('A proof of a direct transfer (feature 73)', () => {
  it('is sent by the traveller, downloaded by the parties byte for byte, and confirmed by the host: declared, never verified', async () => {
    const { host, traveller, stranger, bookingId } = await dueBooking('transfer-1');

    expect((await download(bookingId, traveller)).status).toBe(404);
    const byStranger = await sendProof(bookingId, 'proof.pdf', PDF, stranger);
    expect(byStranger.status).toBe(422);
    expect(await byStranger.json()).toMatchObject({ error: 'NotTheTraveller' });

    const sent = await sendProof(bookingId, 'virement.pdf', PNG, traveller);
    expect(sent.status).toBe(201);
    const proof = (await sent.json()) as { id: string; type: string; size: number };
    expect(proof).toEqual({ id: expect.any(String), type: 'image/png', size: PNG.length });

    const second = await sendProof(bookingId, 'again.pdf', PDF, traveller);
    expect(second.status).toBe(422);
    expect(await second.json()).toMatchObject({ error: 'TransferProofAlreadySent' });

    for (const token of [traveller, host]) {
      const file = await download(bookingId, token);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('image/png');
      expect(Array.from(new Uint8Array(await file.arrayBuffer()))).toEqual(Array.from(PNG));
    }
    expect((await download(bookingId, stranger)).status).toBe(404);
    expect((await download(bookingId)).status).toBe(401);

    // While the host checks, the booking is not paid through the provider.
    const asked = providerPayments;
    expect(await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'PaymentTransferAwaitingHost',
    });
    expect(providerPayments).toBe(asked);

    expect((await command('POST', `/bookings/${bookingId}/transfer/confirm`, undefined, traveller)).status).toBe(
      'ERROR',
    );
    expect((await command('POST', `/bookings/${bookingId}/transfer/confirm`, undefined, host)).status).toBe('SUCCESS');
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'declared', verified: false });

    expect(await command('POST', `/bookings/${bookingId}/transfer/confirm`, undefined, host)).toMatchObject({
      status: 'ERROR',
      error: 'TransferNotAwaitingHost',
    });
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('ERROR');
  });

  it('refuses a file of another type or size, and is contested by the host with a reason: due again', async () => {
    const { host, traveller, bookingId } = await dueBooking('transfer-2');

    const text = await sendProof(bookingId, 'proof.pdf', new TextEncoder().encode('hello'), traveller);
    expect(text.status).toBe(422);
    expect(await text.json()).toMatchObject({ error: 'UnsupportedTransferProofType' });
    const empty = await sendProof(bookingId, 'proof.pdf', new Uint8Array(0), traveller);
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: 'InvalidTransferProofSize' });
    const unnamed = await sendProof(bookingId, '', PDF, traveller);
    expect(unnamed.status).toBe(422);
    expect(await unnamed.json()).toMatchObject({ error: 'InvalidTransferProofName' });

    expect((await sendProof(bookingId, 'proof.pdf', PDF, traveller)).status).toBe(201);

    const noReason = await request('POST', `/bookings/${bookingId}/transfer/contest`, {}, host);
    expect(noReason.status).toBe(400);
    expect(
      await command('POST', `/bookings/${bookingId}/transfer/contest`, { reason: 'x'.repeat(501) }, host),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidContestReason' });
    expect(
      (await command('POST', `/bookings/${bookingId}/transfer/contest`, { reason: 'Nothing came' }, host)).status,
    ).toBe('SUCCESS');
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'due', verified: false });

    expect(await command('POST', `/bookings/${bookingId}/transfer/contest`, { reason: 'Again' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'TransferNotAwaitingHost',
    });
    // Contested, the booking may be paid through the provider again.
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
  });
});

describe('Listings → Payments', () => {
  it('Listings → Payments: the host of the listing Listings made, by its id, is the one Payments lets confirm and read the proof', async () => {
    const { host, traveller, stranger, bookingId, listingId } = await dueBooking('transfer-link-listings');
    const listing = (await (await request('GET', `/listings/${listingId}`, undefined, host)).json()) as { id: string };
    expect(listing.id).toBe(listingId);

    const proof = (await (await sendProof(bookingId, 'proof.pdf', PDF, traveller)).json()) as { id: string };
    expect(proof.id).toEqual(expect.any(String));
    expect((await download(bookingId, host)).status).toBe(200);
    expect((await download(bookingId, stranger)).status).toBe(404);
    expect((await command('POST', `/bookings/${bookingId}/transfer/confirm`, undefined, stranger)).status).toBe(
      'ERROR',
    );
    expect((await command('POST', `/bookings/${bookingId}/transfer/confirm`, undefined, host)).status).toBe('SUCCESS');
  });

  it('Listings → Payments: a proof is refused by name on the listing Listings has not verified, by its id, and taken once an administrator verified it (ADR 107)', async () => {
    const { traveller, bookingId, listingId } = await dueBooking('transfer-link-unverified', false);
    const admin = await account(ADMIN, ['traveller']);
    const listing = (await (await request('GET', `/listings/${listingId}`, undefined, traveller)).json()) as {
      id: string;
      verified: boolean;
    };
    expect(listing).toMatchObject({ id: listingId, verified: false });

    const refused = await sendProof(bookingId, 'proof.pdf', PDF, traveller);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: 'DirectTransferNotOffered' });
    // Nothing was kept: no proof to download, and the booking's payment is still due with no transfer.
    expect((await download(bookingId, traveller)).status).toBe(404);
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'due' });

    expect((await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked' }, admin)).status).toBe(200);
    const sent = await sendProof(bookingId, 'proof.pdf', PDF, traveller);
    expect(sent.status).toBe(201);
    expect(((await sent.json()) as { id: string }).id).toEqual(expect.any(String));
    expect((await download(bookingId, traveller)).status).toBe(200);
  });
});

describe('Accounts → Payments', () => {
  it('Accounts → Payments: the traveller Accounts made, by its id, is the only one Payments lets send a proof', async () => {
    const { traveller, host, bookingId } = await dueBooking('transfer-link-accounts');
    const me = (await (await request('GET', '/accounts/me', undefined, traveller)).json()) as { id: string };
    expect(me.id).toEqual(expect.any(String));

    expect(await (await sendProof(bookingId, 'proof.pdf', PDF, host)).json()).toMatchObject({
      error: 'NotTheTraveller',
    });
    expect((await sendProof(bookingId, 'proof.pdf', PDF, traveller)).status).toBe(201);
  });
});
