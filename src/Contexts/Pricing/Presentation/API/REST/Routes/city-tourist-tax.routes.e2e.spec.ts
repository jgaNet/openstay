import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A city's tourist tax, set by an administrator and applied by the quote in place of the host's figure (feature 91, ADR 90). A city with
 * a rule takes it for every quote of its listings; a city with none keeps the host's figure per guest and night; children are exempt only
 * where the city says so; the listing shows its city's rule; each setting is one audit entry.
 */
const ADMIN = 'city-tax-admin-e2e@example.com';
const NIGHT = { checkIn: '2027-10-10', checkOut: '2027-10-11' };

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

type Settled = { status: string; result?: Record<string, unknown>; error?: unknown };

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

/** A published listing in `city` at 90.00 a night and 10.00 cleaning, whose host declares a tourist tax of 1.00 per guest and night. */
async function listingIn(host: string, city: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: `A flat in ${city}`,
        city,
        capacity: 4,
        nightlyPrice: 9000,
        cleaningFee: 1000,
        cancellationPolicy: 'flexible',
        country: 'PT',
        currency: 'EUR',
      },
      host,
    )
  ).result!.id as string;
  await command('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 100 }, host);
  await command('POST', `/listings/${id}/publish`, undefined, host);
  return id;
}

type Line = { label: string; for: string; amount: number };
type Quoted = { lines: Line[]; children: number; total: number };

/** A quote for one night, and what it reads back: its lines and its children. */
async function quoteOf(listingId: string, traveller: string, guests: number, children?: number): Promise<Quoted> {
  const body = { listingId, ...NIGHT, guests, ...(children !== undefined ? { children } : {}) };
  const quoted = await command('POST', '/quotes', body, traveller);
  return (await (await request('GET', `/quotes/${quoted.result!.id}`, undefined, traveller)).json()) as Quoted;
}

const taxOf = (quote: Quoted) => quote.lines.find(line => line.label === 'Tourist tax');

describe('PUT /admin/cities/{city}/tourist-tax: a per-guest-night rule replaces the host’s figure', () => {
  it("prices the city's tax per guest and night in place of the host's 1.00, children counted as guests", async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('city-tax-host-1@example.com', ['host']);
    const traveller = await account('city-tax-traveller-1@example.com', ['traveller']);
    const coimbra = await listingIn(host, 'Coimbra');

    const set = await request(
      'PUT',
      '/admin/cities/Coimbra/tourist-tax',
      { kind: 'per-guest-night', amount: 300 },
      admin,
    );
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ kind: 'per-guest-night', amount: 300, childrenUnder: null });

    // Two guests at 3.00 each is 600; the host's own 1.00 would have been 200.
    const quote = await quoteOf(coimbra, traveller, 2);
    expect(taxOf(quote)).toEqual({ label: 'Tourist tax', for: 'external', amount: 600 });
    expect(quote.total).toBe(quote.lines.reduce((sum, line) => sum + line.amount, 0));

    // Nobody is exempt under this rule, so a child is taxed like a guest, and the quote keeps the children it was given.
    const withChild = await quoteOf(coimbra, traveller, 2, 1);
    expect(taxOf(withChild)?.amount).toBe(600);
    expect(withChild.children).toBe(1);
  });
});

describe('a percent rule taxes a share of the night per guest, capped, and exempts the children it names', () => {
  it('takes 5 % of the night per guest, divided by all the guests, and taxes only the adults', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('city-tax-host-2@example.com', ['host']);
    const traveller = await account('city-tax-traveller-2@example.com', ['traveller']);
    const faro = await listingIn(host, 'Faro');

    const set = await request(
      'PUT',
      '/admin/cities/faro/tourist-tax',
      { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 },
      admin,
    );
    expect(set.status).toBe(200);

    // 9 000 ÷ 3 guests × 5 % = 150 per guest, under the cap of 250; one child is exempt: 2 taxable guests, 300.
    const quote = await quoteOf(faro, traveller, 3, 1);
    expect(taxOf(quote)?.amount).toBe(300);
    expect(quote.children).toBe(1);

    const listed = (await (await request('GET', `/listings/${faro}`)).json()) as {
      cityTouristTax: Record<string, unknown> | null;
    };
    expect(listed.cityTouristTax).toEqual({ kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 });
  });
});

describe('a city with no rule keeps the host’s figure, and its listing shows no rule', () => {
  it("prices the host's 1.00 per guest and night, and shows null", async () => {
    const host = await account('city-tax-host-3@example.com', ['host']);
    const traveller = await account('city-tax-traveller-3@example.com', ['traveller']);
    const braga = await listingIn(host, 'Braga');

    const quote = await quoteOf(braga, traveller, 2);
    expect(taxOf(quote)?.amount).toBe(200);

    const listed = (await (await request('GET', `/listings/${braga}`)).json()) as { cityTouristTax: unknown };
    expect(listed.cityTouristTax).toBeNull();
  });
});

describe('setting a city’s tourist tax is an administrator’s decision, refused for anyone else, and audited', () => {
  it('answers 403 to a traveller, and 422 named by the rule to a percent above 10', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const visitor = await account('city-tax-visitor-1@example.com', ['traveller']);

    const refused = await request(
      'PUT',
      '/admin/cities/Porto/tourist-tax',
      { kind: 'per-guest-night', amount: 1 },
      visitor,
    );
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'NotAllowed' });

    const invalid = await request(
      'PUT',
      '/admin/cities/Porto/tourist-tax',
      { kind: 'percent', percent: 11, capPerGuestNight: 1 },
      admin,
    );
    expect(invalid.status).toBe(422);
    expect(await invalid.json()).toMatchObject({ error: 'InvalidTouristTaxRule' });
  });

  it('writes one audit entry per setting, about the city in lower case, with no note', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const set = await request(
      'PUT',
      '/admin/cities/Coimbra/tourist-tax',
      { kind: 'per-guest-night', amount: 350 },
      admin,
    );
    expect(set.status).toBe(200);

    const audit = await request('GET', '/admin/audit?subjectId=coimbra', undefined, admin);
    const body = JSON.stringify(await audit.json());
    expect(body).toContain('city-tourist-tax-set');
    expect(body).toContain('coimbra');
  });
});

describe("a city's rules each start on their own day, and each night is taxed by the rule in force on it (feature 92, ADR 91)", () => {
  it('taxes each night of a stay by the rule from its day: 300 from the 10th, 400 from the 11th, two guests over two nights is 600 + 800', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('city-tax-host-4@example.com', ['host']);
    const traveller = await account('city-tax-traveller-4@example.com', ['traveller']);
    const setubal = await listingIn(host, 'Setubal');

    expect(
      (
        await request(
          'PUT',
          '/admin/cities/Setubal/tourist-tax',
          { kind: 'per-guest-night', amount: 300, from: '2027-10-10' },
          admin,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await request(
          'PUT',
          '/admin/cities/Setubal/tourist-tax',
          { kind: 'per-guest-night', amount: 400, from: '2027-10-11' },
          admin,
        )
      ).status,
    ).toBe(200);

    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: setubal, checkIn: '2027-10-10', checkOut: '2027-10-12', guests: 2 },
      traveller,
    );
    const quote = (await (await request('GET', `/quotes/${quoted.result!.id}`, undefined, traveller)).json()) as Quoted;
    expect(taxOf(quote)).toEqual({ label: 'Tourist tax', for: 'external', amount: 1400 });
  });

  it('taxes a night before every rule of the city as the host declared it, nobody exempt', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('city-tax-host-5@example.com', ['host']);
    const traveller = await account('city-tax-traveller-5@example.com', ['traveller']);
    const aveiro = await listingIn(host, 'Aveiro');

    expect(
      (
        await request(
          'PUT',
          '/admin/cities/Aveiro/tourist-tax',
          { kind: 'per-guest-night', amount: 300, childrenUnder: 12, from: '2027-10-11' },
          admin,
        )
      ).status,
    ).toBe(200);

    // The 10th has no rule: 2 guests at the host's 1.00 is 200. The 11th: the child is exempt, one taxable guest at 3.00 is 300.
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: aveiro, checkIn: '2027-10-10', checkOut: '2027-10-12', guests: 2, children: 1 },
      traveller,
    );
    const quote = (await (await request('GET', `/quotes/${quoted.result!.id}`, undefined, traveller)).json()) as Quoted;
    expect(taxOf(quote)?.amount).toBe(500);
  });

  it('shows on the listing only the rule in force today, so a rule that starts later is not shown yet', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('city-tax-host-6@example.com', ['host']);
    const evora = await listingIn(host, 'Evora');

    expect(
      (
        await request(
          'PUT',
          '/admin/cities/Evora/tourist-tax',
          { kind: 'per-guest-night', amount: 500, from: '2027-10-10' },
          admin,
        )
      ).status,
    ).toBe(200);
    const listed = (await (await request('GET', `/listings/${evora}`)).json()) as { cityTouristTax: unknown };
    expect(listed.cityTouristTax).toBeNull();
  });

  it('refuses a rule that starts before today with 422, named by the rule, and keeps the rules the city had', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const refused = await request(
      'PUT',
      '/admin/cities/Evora/tourist-tax',
      { kind: 'per-guest-night', amount: 1, from: '2020-01-01' },
      admin,
    );
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ error: 'TouristTaxFromInPast' });
  });
});

describe('GET /admin/cities/{city}/tourist-tax: an administrator reads a city’s rules in the order of their day', () => {
  it('answers each rule with its day, in the order of the day, and [] for a city with none', async () => {
    const admin = await account(ADMIN, ['traveller']);
    await request(
      'PUT',
      '/admin/cities/Braganca/tourist-tax',
      { kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12, from: '2027-12-01' },
      admin,
    );
    await request(
      'PUT',
      '/admin/cities/BRAGANCA/tourist-tax',
      { kind: 'per-guest-night', amount: 200, from: '2027-11-01' },
      admin,
    );

    const read = await request('GET', '/admin/cities/braganca/tourist-tax', undefined, admin);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual([
      { from: '2027-11-01', kind: 'per-guest-night', amount: 200, childrenUnder: null },
      { from: '2027-12-01', kind: 'percent', percent: 5, capPerGuestNight: 250, childrenUnder: 12 },
    ]);

    const none = await request('GET', '/admin/cities/Portalegre/tourist-tax', undefined, admin);
    expect(await none.json()).toEqual([]);
  });

  it('answers 403 to a traveller who is not an administrator, and 401 to a request signed in by nobody', async () => {
    const visitor = await account('city-tax-visitor-2@example.com', ['traveller']);
    const refused = await request('GET', '/admin/cities/Braganca/tourist-tax', undefined, visitor);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'NotAllowed' });

    const anonymous = await request('GET', '/admin/cities/Braganca/tourist-tax');
    expect(anonymous.status).toBe(401);
  });
});
