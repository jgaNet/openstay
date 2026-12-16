import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A change of dates on an approval, over HTTP (ADR 100): the preview prepares the intention — the stay the booking would become,
 * priced as the command prices it, what it costs now, the digest — for the traveller who made the booking, and refuses what the
 * change would; a change asked for with the approval waits for the person; granting runs it, with the dates the approval carries
 * (ADR 119), and the approval reads executed; an approval without them fails, ApprovalArgumentsMissing; a booking, a term or a
 * price that changed in between is a mismatch, and the approval is failed and given back; from the web, a change needs none. The preview
 * reads what the command reads: the listing's terms (Listings), the season's prices (Pricing), the payment's state (Payments) and
 * the city's cap (Regulations). The application runs against a fake of the provider, which takes every payment it is asked.
 */
const PROVIDER_KEY = 'sk_test_date_change_approvals';
const ADMIN = 'admin-date-change@example.com';

let provider: Server;
let providerUrl: string;
let providerPayments = 0;

beforeAll(async () => {
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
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
    paymentWebhookSecret: 'whsec_test_date_change_approvals',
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

const flat = (city: string) => ({
  title: 'A place',
  city,
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'moderate',
});

async function listing(token: string, city = 'Lisbon'): Promise<string> {
  const id = (await command('POST', '/listings', flat(city), token)).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function booked(traveller: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!.id;
  return (await command('POST', '/bookings', { quoteId }, traveller)).result!.id;
}

type Preview = {
  bookingId: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  nightlyPrices: { date: string; price: number }[];
  total: number;
  currency: string;
  currentCheckIn: string;
  currentCheckOut: string;
  currentTotal: number;
  difference: number;
  digest: string;
};
type Refused = { error?: string; message: string };
async function preview(
  bookingId: string,
  checkIn: string,
  checkOut: string,
  token?: string,
): Promise<{ status: number; body: Preview & Refused }> {
  const response = await request(
    'GET',
    `/bookings/${bookingId}/change-dates/preview?checkIn=${checkIn}&checkOut=${checkOut}`,
    undefined,
    token,
  );
  return { status: response.status, body: (await response.json()) as Preview & Refused };
}

type Booking = { status: string; checkIn: string; checkOut: string; total: number; payment: { status: string } | null };
const read = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

const soon = () => new Date(Date.now() + 30 * 60_000).toISOString();
async function approvalFor(
  token: string,
  bookingId: string,
  digest: string,
  args?: { checkIn: string; checkOut: string },
): Promise<string> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    {
      operation: 'ChangeBookingDates',
      intentionId: bookingId,
      digest,
      expiresAt: soon(),
      ...(args ? { arguments: args } : {}),
    },
    token,
  );
  expect(asked.status).toBe(201);
  return ((await asked.json()) as { id: string }).id;
}
const grant = (token: string, approvalId: string) =>
  command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, token);

const change = (token: string, bookingId: string, checkIn: string, checkOut: string, approvalId?: string) =>
  command('POST', `/bookings/${bookingId}/change-dates`, { checkIn, checkOut, approvalId }, token);

type Approval = { id: string; status: string; result: unknown; error: { name: string; status: number } | null };
const approvalsOf = async (token: string): Promise<Approval[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as Approval[];

describe('Accounts → Booking (Approvals: changing dates)', () => {
  it('previews the change for the traveller, and changes the dates the approval carries, by the booking’s id, when the person grants it', async () => {
    const host = await account('dates-approval-host-1@example.com', ['host']);
    const traveller = await account('dates-approval-traveller-1@example.com', ['traveller']);
    const bookingId = await booked(traveller, await listing(host), '2027-05-02', '2027-05-05');

    // Three nights to two: the nights and the cleaning fee, priced as the command prices them.
    const prepared = await preview(bookingId, '2027-05-02', '2027-05-04', traveller);
    expect(prepared.status).toBe(200);
    expect(prepared.body).toMatchObject({
      bookingId,
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
      nights: 2,
      total: 22000,
      currency: 'EUR',
      currentCheckIn: '2027-05-02',
      currentCheckOut: '2027-05-05',
      currentTotal: 32000,
      difference: -10000,
    });
    expect(prepared.body.nightlyPrices).toEqual([
      { date: '2027-05-02', price: 10000 },
      { date: '2027-05-03', price: 10000 },
    ]);
    expect(prepared.body.digest).toMatch(/^[0-9a-f]{64}$/);
    // The same intention gives the same digest; other dates give another.
    expect((await preview(bookingId, '2027-05-02', '2027-05-04', traveller)).body.digest).toBe(prepared.body.digest);
    expect((await preview(bookingId, '2027-05-02', '2027-05-03', traveller)).body.digest).not.toBe(
      prepared.body.digest,
    );

    // An approval that does not carry the dates cannot run: granted, it fails by that name, and nothing changes.
    const bare = await approvalFor(traveller, bookingId, prepared.body.digest);
    expect((await grant(traveller, bare)).status).toBe('SUCCESS');
    expect((await approvalsOf(traveller)).find(view => view.id === bare)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalArgumentsMissing', status: 422 },
    });
    expect((await read(bookingId, traveller)).checkOut).toBe('2027-05-05');

    const dates = { checkIn: '2027-05-02', checkOut: '2027-05-04' };
    const approvalId = await approvalFor(traveller, bookingId, prepared.body.digest, dates);
    expect(await change(traveller, bookingId, '2027-05-02', '2027-05-04', approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalNotGranted',
    });
    expect((await read(bookingId, traveller)).checkOut).toBe('2027-05-05');

    // Granting changes the dates, as the traveller, with the dates the approval carries.
    expect((await grant(traveller, approvalId)).status).toBe('SUCCESS');
    expect(await read(bookingId, traveller)).toMatchObject({
      status: 'confirmed',
      checkIn: '2027-05-02',
      checkOut: '2027-05-04',
      total: 22000,
    });
    expect((await approvalsOf(traveller)).find(view => view.id === approvalId)).toMatchObject({
      status: 'executed',
      result: { id: bookingId },
    });
    expect(await change(traveller, bookingId, '2027-05-02', '2027-05-04', approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalAlreadyUsed',
    });
  });

  it('fails an approval bound to other dates or to a booking that changed as a mismatch, gives it back, and asks none from the web', async () => {
    const host = await account('dates-approval-host-2@example.com', ['host']);
    const traveller = await account('dates-approval-traveller-2@example.com', ['traveller']);
    const bookingId = await booked(traveller, await listing(host), '2027-06-02', '2027-06-05');

    const prepared = await preview(bookingId, '2027-06-02', '2027-06-04', traveller);
    // The approval carries other dates than the ones previewed: granted, it runs on them and they are not the ones approved — a
    // mismatch, and the approval is failed and given back.
    const approvalId = await approvalFor(traveller, bookingId, prepared.body.digest, {
      checkIn: '2027-06-02',
      checkOut: '2027-06-03',
    });
    await grant(traveller, approvalId);
    expect((await approvalsOf(traveller)).find(view => view.id === approvalId)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalMismatch', status: 422 },
    });
    expect((await read(bookingId, traveller)).checkOut).toBe('2027-06-05');

    // The booking changed in between, from the web, with no approval: the booking the person approved is no longer there.
    expect((await change(traveller, bookingId, '2027-06-03', '2027-06-05')).status).toBe('SUCCESS');
    expect(await change(traveller, bookingId, '2027-06-02', '2027-06-04', approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });

    // A stay the listing cannot give is refused by its own name, and touches no approval.
    expect(await change(traveller, bookingId, '2027-06-05', '2027-06-04', approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'NoNight',
    });
    expect((await approvalsOf(traveller)).find(view => view.id === approvalId)).toMatchObject({ status: 'failed' });

    // Previewed again on the booking as it is now, the approval binds, and granting runs the change.
    const again = await preview(bookingId, '2027-06-02', '2027-06-04', traveller);
    expect(again.body.currentCheckIn).toBe('2027-06-03');
    const second = await approvalFor(traveller, bookingId, again.body.digest, {
      checkIn: '2027-06-02',
      checkOut: '2027-06-04',
    });
    await grant(traveller, second);
    expect(await read(bookingId, traveller)).toMatchObject({ checkIn: '2027-06-02', checkOut: '2027-06-04' });
    expect((await approvalsOf(traveller)).find(view => view.id === second)).toMatchObject({ status: 'executed' });

    // Anyone but the traveller is not found; a date missing is a 400; nobody signed in is a 401.
    expect((await preview(bookingId, '2027-06-02', '2027-06-04', host)).status).toBe(404);
    expect(
      (await request('GET', `/bookings/${bookingId}/change-dates/preview?checkIn=2027-06-02`, undefined, traveller))
        .status,
    ).toBe(400);
    expect((await preview(bookingId, '2027-06-02', '2027-06-04')).status).toBe(401);
  });
});

describe('Listings → Booking (ListingTerms)', () => {
  it('prices the new stay at the terms of the listing the listing request answered, as they are today, and voids an approval once they changed', async () => {
    const host = await account('dates-terms-host@example.com', ['host']);
    const traveller = await account('dates-terms-traveller@example.com', ['traveller']);
    const listingId = await listing(host);
    const bookingId = await booked(traveller, listingId, '2027-07-02', '2027-07-04');

    const before = await preview(bookingId, '2027-07-02', '2027-07-05', traveller);
    expect(before.body).toMatchObject({ total: 32000, currentTotal: 22000, difference: 10000 });
    const approvalId = await approvalFor(traveller, bookingId, before.body.digest, {
      checkIn: '2027-07-02',
      checkOut: '2027-07-05',
    });

    // The host raises the nightly price before the person grants: the new stay costs more, the digest is another, and the
    // approval binds nothing — granted, it fails as a mismatch.
    expect(
      (await command('PUT', `/listings/${listingId}`, { ...flat('Lisbon'), nightlyPrice: 12000 }, host)).status,
    ).toBe('SUCCESS');
    const after = await preview(bookingId, '2027-07-02', '2027-07-05', traveller);
    expect(after.body).toMatchObject({ total: 38000, currentTotal: 22000, difference: 16000 });
    expect(after.body.digest).not.toBe(before.body.digest);
    await grant(traveller, approvalId);
    expect((await approvalsOf(traveller)).find(view => view.id === approvalId)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalMismatch', status: 422 },
    });
    expect((await read(bookingId, traveller)).checkOut).toBe('2027-07-04');
    expect(await change(traveller, bookingId, '2027-07-02', '2027-07-05', approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });
  });
});

describe('Pricing → Booking (StayPrices)', () => {
  it('prices each night of the new stay at the season the host set in Pricing for the listing the listing request answered', async () => {
    const host = await account('dates-season-host@example.com', ['host']);
    const traveller = await account('dates-season-traveller@example.com', ['traveller']);
    const listingId = await listing(host);
    const bookingId = await booked(traveller, listingId, '2027-08-02', '2027-08-04');

    expect(
      (
        await command(
          'POST',
          `/listings/${listingId}/seasonal-prices`,
          { from: '2027-08-04', to: '2027-08-06', nightlyPrice: 15000 },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    const prepared = await preview(bookingId, '2027-08-02', '2027-08-06', traveller);
    expect(prepared.status).toBe(200);
    expect(prepared.body.nightlyPrices).toEqual([
      { date: '2027-08-02', price: 10000 },
      { date: '2027-08-03', price: 10000 },
      { date: '2027-08-04', price: 15000 },
      { date: '2027-08-05', price: 15000 },
    ]);
    expect(prepared.body).toMatchObject({ total: 52000, currentTotal: 22000, difference: 30000 });
  });
});

describe('Payments → Booking (PaymentStatus)', () => {
  it('refuses the preview, as the change is refused, once the payment of the booking the booking request answered is under way', async () => {
    const host = await account('dates-payment-host@example.com', ['host']);
    const traveller = await account('dates-payment-traveller@example.com', ['traveller']);
    const bookingId = await booked(traveller, await listing(host), '2027-09-02', '2027-09-04');
    expect((await read(bookingId, traveller)).payment).toMatchObject({ status: 'due' });
    expect((await preview(bookingId, '2027-09-02', '2027-09-05', traveller)).status).toBe(200);

    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    expect((await read(bookingId, traveller)).payment!.status).not.toBe('due');
    const refused = await preview(bookingId, '2027-09-02', '2027-09-05', traveller);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe('BookingPaymentStarted');
    expect(await change(traveller, bookingId, '2027-09-02', '2027-09-05')).toMatchObject({
      status: 'ERROR',
      error: 'BookingPaymentStarted',
    });
  });
});

describe('Regulations → Booking (CityNightCaps)', () => {
  it('refuses the preview, as the change is refused, when the new stay would pass the cap the administrator set on the city', async () => {
    const admin = await account(ADMIN, ['host']);
    const host = await account('dates-cap-host@example.com', ['host']);
    const traveller = await account('dates-cap-traveller@example.com', ['traveller']);
    const listingId = await listing(host, 'Antwerp');
    const bookingId = await booked(traveller, listingId, '2027-10-02', '2027-10-05');

    expect((await request('PUT', '/admin/cities/Antwerp/night-cap', { nights: 4 }, admin)).status).toBe(200);

    // Three nights booked, a cap of four: one more night is given, two are not.
    expect((await preview(bookingId, '2027-10-02', '2027-10-06', traveller)).status).toBe(200);
    const refused = await preview(bookingId, '2027-10-02', '2027-10-07', traveller);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe('NightCapReached');
    expect(await change(traveller, bookingId, '2027-10-02', '2027-10-07')).toMatchObject({
      status: 'ERROR',
      error: 'NightCapReached',
    });
  });
});
