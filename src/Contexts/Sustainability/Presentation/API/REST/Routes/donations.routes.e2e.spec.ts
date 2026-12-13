import { createHmac, randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Donations (request 80): an account gives an amount, alone or beside its own booking, and pays it at the provider. A donation is read by its
 * donor alone. The relationship Payments → Sustainability is the test below: Payments opens the provider's payment of a donation Sustainability
 * pledged, answers its page by the donation's id, and its webhooks make the donation paid or failed.
 */
const SECRET = 'whsec_donations_test';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let provider: Server;
let providerUrl: string;
/** The references the fake provider was asked for, one entry per request. */
const asked: string[] = [];
/** The provider's payment id it issued per reference, as the provider's webhooks name the payment. */
const issued: Record<string, string> = {};

let app: FastifyApplication;
let bare: FastifyApplication;
let api: string;
let bareApi: string;

beforeAll(async () => {
  provider = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      const { amount, reference } = JSON.parse(body) as { amount: number; reference: string };
      asked.push(reference);
      const id = `pay_${asked.length}`;
      issued[reference] = id;
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({ id, amount, reference, status: 'requires_payment', payUrl: `https://pay.example/${id}` }),
      );
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;

  app = await createApplication({
    clockOffsetDays: 0,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: 'provider-key',
    paymentWebhookSecret: SECRET,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;

  // Without a payment provider, a donation is refused.
  bare = await createApplication({ clockOffsetDays: 0, paymentTtlSeconds: YEAR_SECONDS });
  await bare.start(0);
  bareApi = `${bare.address}/${bare.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
  await bare.stop();
  await new Promise(resolve => provider.close(resolve));
});

const request = (base: string, method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

/** A command answered as request 1 says: 200 with its result, or a refusal named by its rule. */
async function act(base: string, method: string, path: string, body: unknown, token: string) {
  const response = await request(base, method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { ok: true as const, result: payload as { id: string } };
  return { ok: false as const, error: payload.error as string };
}

type Person = { token: string };

async function account(email: string, roles: string[] = ['traveller']): Promise<Person> {
  const accepted = await request(api, 'POST', '/accounts', { email, password: 'a-long-password', roles });
  const { operationId } = (await accepted.json()) as { operationId: string };
  await settle(operationId);
  const login = await request(api, 'POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token };
}

async function settle(operationId: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (await request(api, 'GET', `/operations/${operationId}`)).json()) as { status: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

type DonationBody = {
  id: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: string;
  payUrl: string | null;
  fee: number;
};

async function read(id: string, token: string): Promise<DonationBody> {
  return (await (await request(api, 'GET', `/donations/${id}`, undefined, token)).json()) as DonationBody;
}

/** Polls a donation until `done` says it is there, as the events that move it are asynchronous. */
async function until(id: string, token: string, done: (d: DonationBody) => boolean): Promise<DonationBody> {
  let last = await read(id, token);
  for (let attempt = 0; attempt < 200 && !done(last); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    last = await read(id, token);
  }
  return last;
}

/** A webhook of the provider, signed as the provider signs it (request 26). */
function webhook(type: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
    body: raw,
  });
}

describe('Donations (request 80)', () => {
  it('is refused without a payment provider', async () => {
    const person = await (async () => {
      const accepted = await request(bareApi, 'POST', '/accounts', {
        email: 'bare@example.com',
        password: 'a-long-password',
        roles: ['traveller'],
      });
      const { operationId } = (await accepted.json()) as { operationId: string };
      for (let attempt = 0; attempt < 200; attempt++) {
        const record = (await (await request(bareApi, 'GET', `/operations/${operationId}`)).json()) as {
          status: string;
        };
        if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') break;
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      const login = await request(bareApi, 'POST', '/accounts/login', {
        email: 'bare@example.com',
        password: 'a-long-password',
      });
      return { token: ((await login.json()) as { token: string }).token };
    })();

    const refused = await act(bareApi, 'POST', '/donations', { amount: 500 }, person.token);
    expect(refused).toEqual({ ok: false, error: 'NoPaymentProvider' });
  });

  it('refuses an amount under 100 cents and a public donation without a name', async () => {
    const donor = await account('donor-refused@example.com');

    expect(await act(api, 'POST', '/donations', { amount: 99 }, donor.token)).toEqual({
      ok: false,
      error: 'InvalidDonationAmount',
    });
    expect(await act(api, 'POST', '/donations', { amount: 500, public: true }, donor.token)).toEqual({
      ok: false,
      error: 'InvalidDonationName',
    });
  });

  it('is pledged, and the provider page the donor pays at is read by its id (Payments → Sustainability)', async () => {
    const donor = await account('donor-page@example.com');

    const given = await act(api, 'POST', '/donations', { amount: 500, public: true, name: 'Ana' }, donor.token);
    expect(given.ok).toBe(true);
    if (!given.ok) return;
    const id = given.result.id;

    const donation = await until(id, donor.token, d => d.payUrl !== null);
    expect(donation).toMatchObject({
      id,
      amount: 500,
      bookingId: null,
      public: true,
      name: 'Ana',
      status: 'pending',
      fee: 0,
    });
    expect(donation.payUrl).toMatch(/^https:\/\/pay\.example\//);
    // The provider was asked once for this donation, under its reference.
    expect(asked.filter(reference => reference === `donation:${id}`)).toHaveLength(1);
  });

  it('is paid with the fee when the provider says so, and the donor reads it (Payments → Sustainability)', async () => {
    const donor = await account('donor-paid@example.com');
    const given = await act(api, 'POST', '/donations', { amount: 1000 }, donor.token);
    if (!given.ok) throw new Error(given.error);
    const id = given.result.id;
    await until(id, donor.token, d => d.payUrl !== null);

    const res = await webhook('payment.succeeded', {
      id: issued[`donation:${id}`],
      reference: `donation:${id}`,
      amount: 1000,
      fee: 25,
    });
    expect(res.status).toBe(200);

    const paid = await until(id, donor.token, d => d.status === 'paid');
    expect(paid).toMatchObject({ id, status: 'paid', fee: 25, name: null, public: false });
  });

  it('is failed when the provider says so, and the donor may give again', async () => {
    const donor = await account('donor-failed@example.com');
    const given = await act(api, 'POST', '/donations', { amount: 300 }, donor.token);
    if (!given.ok) throw new Error(given.error);
    const id = given.result.id;
    await until(id, donor.token, d => d.payUrl !== null);

    await webhook('payment.failed', {
      id: issued[`donation:${id}`],
      reference: `donation:${id}`,
      amount: 300,
      reason: 'declined',
    });

    const failed = await until(id, donor.token, d => d.status === 'failed');
    expect(failed).toMatchObject({ id, status: 'failed', fee: 0 });
    const again = await act(api, 'POST', '/donations', { amount: 300 }, donor.token);
    expect(again.ok).toBe(true);
  });

  it('is read by its donor alone, and the donor lists their own, the most recent first', async () => {
    const donor = await account('donor-list@example.com');
    const other = await account('donor-other@example.com');
    const first = await act(api, 'POST', '/donations', { amount: 200 }, donor.token);
    const second = await act(api, 'POST', '/donations', { amount: 400 }, donor.token);
    if (!first.ok || !second.ok) throw new Error('a donation was refused');

    expect((await request(api, 'GET', `/donations/${first.result.id}`, undefined, other.token)).status).toBe(404);
    expect((await request(api, 'GET', '/donations/no-such-donation', undefined, donor.token)).status).toBe(404);

    const mine = (await (
      await request(api, 'GET', '/donations/mine', undefined, donor.token)
    ).json()) as DonationBody[];
    expect(mine.map(d => d.id)).toEqual([second.result.id, first.result.id]);
    const theirs = (await (
      await request(api, 'GET', '/donations/mine', undefined, other.token)
    ).json()) as DonationBody[];
    expect(theirs).toEqual([]);
  });
});

function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** A command answered 202 whose operation succeeds: its result's id, the id the thing was made with, or '' when it made none. */
async function commandAccepted(method: string, path: string, body: unknown, token: string): Promise<string> {
  const accepted = await request(api, method, path, body, token);
  expect(accepted.status).toBe(202);
  const { operationId } = (await accepted.json()) as { operationId: string };
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (await request(api, 'GET', `/operations/${operationId}`, undefined, token)).json()) as {
      status: string;
      result?: { id: string };
      error?: string;
    };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') {
      if (record.status !== 'SUCCESS') throw new Error(`${path} ended ${record.status} ${record.error ?? ''}`);
      return record.result ? record.result.id : '';
    }
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

describe('Booking → Sustainability', () => {
  it("a donation is given beside the donor's own booking, and a booking that is not theirs is refused", async () => {
    const host = await account('booking-host@example.com', ['host']);
    const traveller = await account('booking-traveller@example.com', ['traveller']);
    const stranger = await account('booking-stranger@example.com', ['traveller']);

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
    const quoteId = await commandAccepted(
      'POST',
      '/quotes',
      { listingId, checkIn: day(1), checkOut: day(3), guests: 2 },
      traveller.token,
    );
    const bookingId = await commandAccepted('POST', '/bookings', { quoteId }, traveller.token);

    const given = await act(api, 'POST', '/donations', { amount: 500, bookingId }, traveller.token);
    expect(given.ok).toBe(true);
    if (!given.ok) return;
    const donation = await read(given.result.id, traveller.token);
    expect(donation).toMatchObject({ bookingId, amount: 500, status: 'pending' });

    expect(await act(api, 'POST', '/donations', { amount: 500, bookingId }, stranger.token)).toEqual({
      ok: false,
      error: 'DonationBookingNotYours',
    });
    expect(
      await act(api, 'POST', '/donations', { amount: 500, bookingId: 'no-such-booking' }, traveller.token),
    ).toEqual({
      ok: false,
      error: 'DonationBookingNotYours',
    });
  });

  it('counts a booking in the transparency figures of the month it was confirmed, which the booking answer names', async () => {
    const thisMonth = new Date().toISOString().slice(0, 7);
    const bookingsOf = async () =>
      ((await (await fetch(`${api}/transparency?month=${thisMonth}`)).json()) as { bookings: number }).bookings;
    const before = await bookingsOf();

    const host = await account('booking-count-host@example.com', ['host']);
    const traveller = await account('booking-count-traveller@example.com', ['traveller']);
    const listingId = await commandAccepted(
      'POST',
      '/listings',
      {
        title: 'A counted place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      host.token,
    );
    await commandAccepted('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const quoteId = await commandAccepted(
      'POST',
      '/quotes',
      { listingId, checkIn: day(1), checkOut: day(3), guests: 2 },
      traveller.token,
    );
    await commandAccepted('POST', '/bookings', { quoteId }, traveller.token);

    // An instant booking is confirmed at once, so the month counts it once (feature 82).
    expect(await bookingsOf()).toBe(before + 1);
  });
});

describe('Donors (request 81)', () => {
  /** The month the clock is in now, in UTC, as Port Ouvert reads it (no offset in this test). */
  const thisMonth = new Date().toISOString().slice(0, 7);

  /** Gives a donation, and has the provider say it is paid, so the donation is paid at the clock's moment. */
  async function paidDonation(
    donor: Person,
    fields: { amount: number; public?: boolean; name?: string | null },
  ): Promise<string> {
    const given = await act(api, 'POST', '/donations', fields, donor.token);
    if (!given.ok) throw new Error(given.error);
    const id = given.result.id;
    await until(id, donor.token, d => d.payUrl !== null);
    const res = await webhook('payment.succeeded', {
      id: issued[`donation:${id}`],
      reference: `donation:${id}`,
      amount: fields.amount,
      fee: 0,
    });
    expect(res.status).toBe(200);
    await until(id, donor.token, d => d.status === 'paid');
    return id;
  }

  it('refuses a month that is not YYYY-MM, and says nothing of who gave', async () => {
    for (const path of ['/donors', '/donors?month=2026-13', '/donors?month=2026-1', '/donors?month=May']) {
      const res = await request(api, 'GET', path);
      expect(res.status).toBe(400);
    }
  });

  it('lists a month with no public donors as []', async () => {
    const res = await request(api, 'GET', '/donors?month=1999-01');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('lists only the public paid donations of the month, largest first, the earlier paid first on a tie, each on its own', async () => {
    const donor = await account('donors-list@example.com');
    await paidDonation(donor, { amount: 1000, public: true, name: 'Ana-r81' });
    await paidDonation(donor, { amount: 2500, public: true, name: 'Bo-r81' });
    await paidDonation(donor, { amount: 5000, public: false, name: null });
    await paidDonation(donor, { amount: 1000, public: true, name: 'Ana-r81' });
    // Pending and failed donations are never listed.
    await act(api, 'POST', '/donations', { amount: 9000, public: true, name: 'Pending-r81' }, donor.token);
    const failedGiven = await act(
      api,
      'POST',
      '/donations',
      { amount: 8000, public: true, name: 'Failed-r81' },
      donor.token,
    );
    if (!failedGiven.ok) throw new Error(failedGiven.error);
    await until(failedGiven.result.id, donor.token, d => d.payUrl !== null);
    await webhook('payment.failed', {
      id: issued[`donation:${failedGiven.result.id}`],
      reference: `donation:${failedGiven.result.id}`,
      amount: 8000,
    });

    const res = await request(api, 'GET', `/donors?month=${thisMonth}`);
    expect(res.status).toBe(200);
    const list = (await res.json()) as Array<{ name: string; amount: number }>;
    for (const entry of list) expect(Object.keys(entry).sort()).toEqual(['amount', 'name']);

    const mine = list.filter(d => /-r81$/.test(d.name));
    expect(mine).toEqual([
      { name: 'Bo-r81', amount: 2500 },
      { name: 'Ana-r81', amount: 1000 },
      { name: 'Ana-r81', amount: 1000 },
    ]);
    expect(list.some(d => d.name === 'Pending-r81' || d.name === 'Failed-r81')).toBe(false);
  });
});
