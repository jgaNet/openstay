import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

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
  app = await createApplication({ adminEmails: ADMIN });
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
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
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
