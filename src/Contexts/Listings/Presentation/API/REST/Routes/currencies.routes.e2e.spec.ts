import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Currencies, over HTTP (feature 87, ADR 86): a listing is priced in a currency, the quote and the booking made from it stay in it, a
 * search never compares two currencies, and the currency changes no more once a quote of the listing is still valid.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function accountWith(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId, undefined);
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
    ).json()) as { status: string; result?: { id: string }; error?: unknown };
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
async function publishedListing(host: string, currency?: string, city = 'London'): Promise<string> {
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

/** The prices of a listing's nights, as Pricing answers them. */
const pricesOf = async (listingId: string, token: string) => {
  const body = (await read(`/listings/${listingId}/prices?from=2027-07-01&to=2027-07-02`, token)) as
    { prices: unknown[] } | unknown[];
  return Array.isArray(body) ? body : body.prices;
};

describe('POST /v1/listings and PUT /v1/listings/{id}/currency', () => {
  it('is in euros when none is given, refuses a currency it does not price in, and is set by its host', async () => {
    const host = await accountWith('host.currency.set@example.com', ['host']);
    const id = await publishedListing(host);
    expect(await read(`/listings/${id}`)).toMatchObject({ id, currency: 'EUR' });

    expect(await command('PUT', `/listings/${id}/currency`, { currency: 'USD' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidCurrency',
    });
    expect(await command('PUT', `/listings/${id}/currency`, { currency: 'JPY' }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await read(`/listings/${id}`)).toMatchObject({ id, currency: 'JPY' });
    expect((await request('PUT', `/listings/${id}/currency`, {}, host)).status).toBe(400);
  });
});

describe('Accounts → Listings', () => {
  it('lets a manager of an organisation made in Accounts, by the id it answered, set the currency of a listing in it', async () => {
    const host = await accountWith('host.currency.organisation@example.com', ['host']);
    const organisation = (await command('POST', '/organisations', { name: 'Thames Lets' }, host)).result!.id;
    const id = await publishedListing(host, 'GBP');
    await command('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, host);

    expect(await command('PUT', `/listings/${id}/currency`, { currency: 'CHF' }, host)).toMatchObject({
      status: 'SUCCESS',
    });
    expect(await read(`/listings/${id}`)).toMatchObject({ id, organisationId: organisation, currency: 'CHF' });
  });
});

describe('Listings → Booking', () => {
  it('quotes a listing made in Listings, by its id, in its currency, and searches by currency', async () => {
    const host = await accountWith('host.currency.quote@example.com', ['host']);
    const traveller = await accountWith('traveller.currency.quote@example.com', ['traveller']);
    const id = await publishedListing(host, 'GBP', 'Currencyton');

    const quote = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-09-01', checkOut: '2027-09-03', guests: 2 },
      traveller,
    );
    expect(quote.status).toBe('SUCCESS');
    expect(await read(`/quotes/${quote.result!.id}`, traveller)).toMatchObject({ listingId: id, currency: 'GBP' });

    const inPounds = (await read('/listings?city=Currencyton&currency=GBP')) as { id: string; currency: string }[];
    const inEuros = (await read('/listings?city=Currencyton&maxPrice=50000')) as { id: string }[];
    expect(inPounds.map(each => [each.id, each.currency])).toEqual([[id, 'GBP']]);
    expect(inEuros).toEqual([]);
  });
});

describe('Booking → Listings', () => {
  it('refuses to change the currency of a listing once a quote made in Booking of it is still valid', async () => {
    const host = await accountWith('host.currency.locked@example.com', ['host']);
    const traveller = await accountWith('traveller.currency.locked@example.com', ['traveller']);
    const id = await publishedListing(host, 'GBP');
    const quote = await command(
      'POST',
      '/quotes',
      { listingId: id, checkIn: '2027-10-01', checkOut: '2027-10-03', guests: 2 },
      traveller,
    );
    expect(await read(`/quotes/${quote.result!.id}`, traveller)).toMatchObject({ listingId: id });

    expect(await command('PUT', `/listings/${id}/currency`, { currency: 'EUR' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'ListingCurrencyIsCommitted',
    });
    expect(await read(`/listings/${id}`)).toMatchObject({ id, currency: 'GBP' });
  });
});

describe('Listings → Pricing', () => {
  it('refuses one season on listings made in Listings in two currencies, and prices none of them', async () => {
    const host = await accountWith('host.currency.season@example.com', ['host']);
    const pounds = await publishedListing(host, 'GBP');
    const euros = await publishedListing(host);

    expect(
      await command(
        'POST',
        '/hosts/me/seasonal-prices',
        { listingIds: [pounds, euros], from: '2027-07-01', to: '2027-07-03', nightlyPrice: 20000 },
        host,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'ListingsInSeveralCurrencies' });
    expect(await pricesOf(pounds, host)).toEqual([{ date: '2027-07-01', nightlyPrice: 12000 }]);
  });
});

describe('Accounts → Pricing', () => {
  it('sets one season on the listings of one currency of a host made in Accounts', async () => {
    const host = await accountWith('host.currency.season.one@example.com', ['host']);
    const first = await publishedListing(host, 'JPY');
    const second = await publishedListing(host, 'JPY');

    expect(
      await command(
        'POST',
        '/hosts/me/seasonal-prices',
        { listingIds: [first, second], from: '2027-07-01', to: '2027-07-03', nightlyPrice: 20000 },
        host,
      ),
    ).toMatchObject({ status: 'SUCCESS' });
    expect(await pricesOf(second, host)).toEqual([{ date: '2027-07-01', nightlyPrice: 20000 }]);
  });
});
