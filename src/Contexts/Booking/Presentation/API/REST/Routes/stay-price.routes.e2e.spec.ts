import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * What a stay would cost, read by anyone (ADR 102): the same lines and total a signed-in traveller's quote carries for the
 * same stay, nothing held; refused by the rule's name where a quote would be; a listing nobody has is not found.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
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

type Settled = { status: string; result?: { id: string }; error?: string };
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

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Price = {
  lines: { label: string; amount: number }[];
  total: number;
  nights: number;
  at: string;
  code: string | null;
};
const price = (listingId: string, query: string) => request('GET', `/listings/${listingId}/price?${query}`);

describe('The price of a stay, for anyone', () => {
  let hostToken: string;
  let listingId: string;
  const suffix = Date.now();

  beforeAll(async () => {
    hostToken = await account(`price-host-${suffix}@example.com`, ['host']);
    listingId = (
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
        hostToken,
      )
    ).result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, hostToken);
  });

  it('answers a signed-out caller the lines and the total a traveller’s quote carries for the same stay, and holds nothing', async () => {
    const answer = await price(listingId, 'checkIn=2027-03-01&checkOut=2027-03-04&guests=2');
    expect(answer.status).toBe(200);
    const read = (await answer.json()) as Price;
    expect(read).toMatchObject({
      listingId,
      checkIn: '2027-03-01',
      checkOut: '2027-03-04',
      guests: 2,
      children: 0,
      nights: 3,
      currency: 'EUR',
      code: null,
    });
    expect(read.total).toBe(3 * 10000 + 2000);
    expect(Date.parse(read.at)).not.toBeNaN();

    const travellerToken = await account(`price-traveller-${suffix}@example.com`, ['traveller']);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 },
        travellerToken,
      )
    ).result!.id;
    const quote = (await (await request('GET', `/quotes/${quoteId}`, undefined, travellerToken)).json()) as Price;
    expect(read.lines).toEqual(quote.lines);
    expect(read.total).toBe(quote.total);

    // Nothing was held for the signed-out reader: the traveller's quotes are theirs alone, and there is one.
    const mine = (await (await request('GET', '/quotes/mine', undefined, travellerToken)).json()) as unknown[];
    expect(mine).toHaveLength(1);
  });

  it('lets the host read the price of their own listing, where a quote of it is refused to them', async () => {
    expect(
      (
        await request(
          'GET',
          `/listings/${listingId}/price?checkIn=2027-03-01&checkOut=2027-03-02&guests=1`,
          undefined,
          hostToken,
        )
      ).status,
    ).toBe(200);
  });

  it('refuses by the rule’s name what a quote refuses: too many guests, no night, a stay the listing does not take', async () => {
    const crowd = await price(listingId, 'checkIn=2027-03-01&checkOut=2027-03-04&guests=3');
    expect(crowd.status).toBe(400);
    expect(await crowd.json()).toMatchObject({ error: 'TooManyGuests' });
    const none = await price(listingId, 'checkIn=2027-03-04&checkOut=2027-03-01&guests=2');
    expect(none.status).toBe(400);
    expect(await none.json()).toMatchObject({ error: 'NoNight' });
    const shape = await price(listingId, 'checkIn=2027-03-01&guests=2');
    expect(shape.status).toBe(400);
  });

  it('answers 404 for a listing nobody has', async () => {
    const answer = await price(
      '00000000-0000-4000-8000-000000000000',
      'checkIn=2027-03-01&checkOut=2027-03-04&guests=2',
    );
    expect(answer.status).toBe(404);
    expect(await answer.json()).toMatchObject({ error: 'NotFound' });
  });
});
