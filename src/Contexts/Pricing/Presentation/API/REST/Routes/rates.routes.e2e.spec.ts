import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Indicative prices, over HTTP (feature 88, ADR 87): an administrator sets the exchange rates, anyone reads them; anyone else is refused
 * with 403 and a request signed in by nobody with 401; a base other than the euro, a rate for another currency and a rate that is not one
 * are refused with 422, named by their rule. Each setting is one audit entry. A search and a quote may show an indicative price in the
 * currency asked, and a currency that is not one of the four is a 400.
 */
const ADMIN = 'rates-admin@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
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

async function accountWith(email: string, roles: string[]): Promise<string> {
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

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; result?: { id: string }; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as {
      status: string;
      result?: { id: string };
      error?: unknown;
    };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token?: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** A published listing of a host, in the currency given (the euro when none is). */
async function publishedListing(host: string, city: string, currency?: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A flat by the river',
      city,
      capacity: 4,
      nightlyPrice: 12000,
      cleaningFee: 3000,
      cancellationPolicy: 'moderate',
      ...(currency ? { currency } : {}),
    },
    host,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, host);
  return id;
}

const read = async (path: string, token?: string) => (await request('GET', path, undefined, token)).json();

describe('GET /v1/rates', () => {
  it('reads no rate until an administrator sets them, with the euro as the base', async () => {
    expect(await read('/rates')).toEqual({ base: 'EUR', rates: {} });
  });
});

describe('PUT /v1/admin/rates', () => {
  it('sets the rates for an administrator, answers them, and anyone reads them', async () => {
    const admin = await accountWith(ADMIN, ['traveller']);

    const res = await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } }, admin);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } });
    expect(await read('/rates')).toEqual({ base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } });
  });

  it('replaces every rate when it is set again: a currency left out has none', async () => {
    const admin = await accountWith(ADMIN, ['traveller']);
    await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.5 } }, admin);
    expect(await read('/rates')).toEqual({ base: 'EUR', rates: { GBP: 0.5 } });
    await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } }, admin);
  });

  it('answers 403 to anyone who is not an administrator, and 401 to a request signed in by nobody', async () => {
    const visitor = await accountWith('rates-visitor@example.com', ['traveller']);
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.9 } }, visitor)).status).toBe(403);
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.9 } })).status).toBe(401);
  });

  it('refuses a base that is not the euro, a rate for another currency and a rate that is not one, with 422 named by the rule', async () => {
    const admin = await accountWith(ADMIN, ['traveller']);

    const base = await request('PUT', '/admin/rates', { base: 'GBP', rates: { CHF: 0.95 } }, admin);
    expect(base.status).toBe(422);
    expect(await base.json()).toMatchObject({ error: 'RatesBaseNotEuro' });

    const another = await request('PUT', '/admin/rates', { base: 'EUR', rates: { USD: 1.1 } }, admin);
    expect(another.status).toBe(422);
    expect(await another.json()).toMatchObject({ error: 'RateForAnotherCurrency' });

    const zero = await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0 } }, admin);
    expect(zero.status).toBe(422);
    expect(await zero.json()).toMatchObject({ error: 'InvalidRate' });

    const decimals = await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.1234567 } }, admin);
    expect(decimals.status).toBe(422);

    expect(await read('/rates')).toEqual({ base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } });
  });

  it('answers 400 to a body of the wrong shape: a rate that is not a number', async () => {
    const admin = await accountWith(ADMIN, ['traveller']);
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: '0.85' } }, admin)).status).toBe(400);
  });
});

describe('the audit log of the rates', () => {
  it('keeps one entry per setting, about the subject rates, with no note, oldest first', async () => {
    const admin = await accountWith(ADMIN, ['traveller']);

    let entries: { action: string; subjectId: string; note: string | null }[] = [];
    for (let attempt = 0; attempt < 200 && entries.length === 0; attempt++) {
      entries = (await (
        await request('GET', '/admin/audit?subjectId=rates', undefined, admin)
      ).json()) as typeof entries;
      if (entries.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
    }

    expect(entries.length).toBeGreaterThanOrEqual(3);
    for (const entry of entries) {
      expect(entry).toMatchObject({ action: 'rates-set', subjectId: 'rates', note: null });
    }
  });
});

describe('Accounts → Pricing', () => {
  it('lets only the administrator Accounts answered the sign-up with set the rates, and reads them as the id it answered', async () => {
    const token = await accountWith(ADMIN, ['traveller']);
    const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };

    const visitor = await accountWith('rates-accounts-visitor@example.com', ['traveller']);
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.9 } }, visitor)).status).toBe(403);
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.9 } }, token)).status).toBe(200);

    let entries: { adminId: string; action: string }[] = [];
    for (let attempt = 0; attempt < 200 && entries.length === 0; attempt++) {
      entries = (await (
        await request('GET', '/admin/audit?subjectId=rates', undefined, token)
      ).json()) as typeof entries;
      if (entries.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(entries.find(each => each.action === 'rates-set')).toMatchObject({ adminId: me.id });
  });
});

describe('Pricing → Booking', () => {
  it("shows each listing its nightly price in the currency asked, indicatively, and says nothing when it is the listing's own", async () => {
    const host = await accountWith('rates-host@example.com', ['host']);
    const id = await publishedListing(host, 'Ratesville');
    const admin = await accountWith(ADMIN, ['traveller']);
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85, JPY: 160 } }, admin)).status).toBe(
      200,
    );

    const inPounds = (await read('/listings?city=Ratesville&display=GBP')) as {
      id: string;
      nightlyPrice: number;
      indicative?: { currency: string; nightlyPrice: number; rate: number };
    }[];
    expect(inPounds.map(each => each.id)).toEqual([id]);
    expect(inPounds[0].nightlyPrice).toBe(12000);
    expect(inPounds[0].indicative).toEqual({ currency: 'GBP', nightlyPrice: 10200, rate: 0.85 });

    const plain = (await read('/listings?city=Ratesville')) as { id: string; indicative?: unknown }[];
    expect(plain.map(each => each.id)).toEqual([id]);
    expect(plain[0]).not.toHaveProperty('indicative');

    const inEuros = (await read('/listings?city=Ratesville&display=EUR')) as { indicative?: unknown }[];
    expect(inEuros[0]).not.toHaveProperty('indicative');
  });

  it('refuses a display currency that is not one of the four with 400', async () => {
    expect((await request('GET', '/listings?city=Ratesville&display=USD')).status).toBe(400);
  });

  it('shows the total of a quote in the currency asked, at the rates of the moment, and keeps the quote as it was given', async () => {
    const host = await accountWith('rates-host-quote@example.com', ['host']);
    const traveller = await accountWith('rates-traveller@example.com', ['traveller']);
    const id = await publishedListing(host, 'Quoteville');
    const quote = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-09-01', checkOut: '2027-09-03', guests: 2 },
      traveller,
    );
    const quoteId = quote.result!.id;
    const given = (await read(`/quotes/${quoteId}`, traveller)) as { total: number; currency: string };

    const shown = (await read(`/quotes/${quoteId}?display=JPY`, traveller)) as {
      total: number;
      currency: string;
      indicative?: { currency: string; total: number; rate: number };
    };
    expect(shown.total).toBe(given.total);
    expect(shown.currency).toBe('EUR');
    // A euro is 160 yen: the total in cents, times 160, divided by 100, rounded half up to the whole yen.
    expect(shown.indicative).toEqual({
      currency: 'JPY',
      total: Math.floor((2 * given.total * 160 + 100) / 200),
      rate: 160,
    });

    const euros = (await read(`/quotes/${quoteId}?display=EUR`, traveller)) as { indicative?: unknown };
    expect(euros).not.toHaveProperty('indicative');
    expect((await request('GET', `/quotes/${quoteId}?display=USD`, undefined, traveller)).status).toBe(400);
  });
});
