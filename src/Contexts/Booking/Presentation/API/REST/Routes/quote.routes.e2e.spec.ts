import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const send = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
const read = (path: string, token?: string) => send('GET', path, undefined, token);

type Outcome = { status: string; result?: { id: string }; error?: { type: string } };

/** Follows an operation to its outcome, as a client does. */
async function outcome(response: Response, token?: string): Promise<Outcome> {
  expect(response.status).toBe(202);
  const { operationId } = await response.json();
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await read(`/operations/${operationId}`, token)).json();
    if (record.status !== 'PENDING') return record;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function account(email: string, roles: string[]): Promise<string> {
  await outcome(await send('POST', '/accounts', { email, password: 'correct horse', roles }));
  const login = await send('POST', '/accounts/login', { email, password: 'correct horse' });
  return (await login.json()).token;
}

/** A day `days` from today, `YYYY-MM-DD`. */
const inDays = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe('a quote', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let listing: string;
  const command = async (method: string, path: string, body: unknown, token: string) =>
    outcome(await send(method, path, body, token), token);
  const ask = (body: object, token = traveller) =>
    command(
      'POST',
      '/quotes',
      { listingId: listing, checkIn: inDays(10), checkOut: inDays(13), guests: 2, ...body },
      token,
    );

  beforeAll(async () => {
    host = await account('quote-host@example.com', ['host', 'traveller']);
    traveller = await account('quote-traveller@example.com', ['traveller']);
    other = await account('quote-other@example.com', ['traveller']);
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A quoted place',
        city: 'Ghent',
        capacity: 3,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      host,
    );
    listing = drafted.result!.id;
  });

  it('declares the tourist tax on the listing, 0 until declared, refusing an amount that is none', async () => {
    expect(await (await read(`/listings/${listing}`, host)).json()).toMatchObject({ touristTax: 0 });
    expect((await command('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 150 }, host)).status).toBe(
      'SUCCESS',
    );
    expect(await (await read(`/listings/${listing}`, host)).json()).toMatchObject({ touristTax: 150 });
    const refused = await command('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: -1 }, host);
    expect(refused.error?.type).toBe('InvalidTouristTax');
    const stranger = await command('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 9 }, traveller);
    expect(stranger.error?.type).toBe('NotTheListingHost');
    expect((await send('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 'x' }, host)).status).toBe(400);
  });

  it('is refused for a listing that is not published', async () => {
    expect((await ask({})).error?.type).toBe('ListingNotPublished');
  });

  describe('of a published listing', () => {
    beforeAll(async () => {
      await command('POST', `/listings/${listing}/publish`, undefined, host);
      await command('PUT', `/listings/${listing}/stay-limits`, { minNights: 2, maxNights: 5 }, host);
      await command('POST', `/listings/${listing}/block`, { from: inDays(20), to: inDays(21) }, host);
    });

    it('names every euro, and only its traveller reads it, as it was given', async () => {
      const asked = await ask({});
      expect(asked.status).toBe('SUCCESS');
      const id = asked.result!.id;

      await command('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: 999 }, host);
      const response = await read(`/quotes/${id}`, traveller);
      expect(response.status).toBe(200);
      const quote = await response.json();
      expect(quote).toEqual({
        id,
        listingId: listing,
        checkIn: inDays(10),
        checkOut: inDays(13),
        guests: 2,
        nights: 3,
        lines: [
          { label: 'Nights', for: 'host', amount: 30000 },
          { label: 'Cleaning fee', for: 'host', amount: 2500 },
          { label: 'Tourist tax', for: 'external', amount: 900 },
          { label: 'Platform fee', for: 'platform', amount: 0 },
        ],
        total: 33400,
        cancellationPolicy: 'moderate',
        validUntil: expect.any(String),
      });
      const ttl = Date.parse(quote.validUntil) - Date.now();
      expect(ttl).toBeGreaterThan(1700 * 1000);
      expect(ttl).toBeLessThanOrEqual(1800 * 1000);

      expect((await read(`/quotes/${id}`, other)).status).toBe(404);
      expect((await read(`/quotes/${id}`)).status).toBe(401);
      expect((await read('/quotes/missing', traveller)).status).toBe(404);
    });

    it.each([
      ['more guests than it takes', { guests: 4 }, 'TooManyGuests'],
      ['a check-in before today', { checkIn: inDays(-1) }, 'CheckInInThePast'],
      ['a night that cannot be booked', { checkIn: inDays(19), checkOut: inDays(22) }, 'NightsNotAvailable'],
      ['a stay shorter than it takes', { checkOut: inDays(11) }, 'StayLengthNotTaken'],
      ['a stay longer than it takes', { checkOut: inDays(16) }, 'StayLengthNotTaken'],
    ])('is refused for %s', async (_, body, type) => {
      expect((await ask(body)).error?.type).toBe(type);
    });

    it('is refused to the listing’s host, and to an account that is no traveller', async () => {
      expect((await ask({}, host)).error?.type).toBe('OwnListing');
      const onlyHost = await account('quote-only-host@example.com', ['host']);
      expect((await ask({}, onlyHost)).error?.type).toBe('NotATraveller');
    });

    it('refuses a body of the wrong shape with 400', async () => {
      expect((await send('POST', '/quotes', { listingId: listing, guests: 2 }, traveller)).status).toBe(400);
    });
  });
});
