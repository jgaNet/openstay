import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host sets the nightly price of many nights in one request, all or nothing: a night that is past, given twice or priced below
 * the floor refuses the whole change. A night not given keeps its price, and a quote given before keeps the prices it showed.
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

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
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

/** A published listing in Lisbon that takes four guests, and returns its id. */
async function listing(token: string): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 10000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests: number) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const linesOf = async (quoteId: string, token: string) =>
  (
    (await (await request('GET', `/quotes/${quoteId}`, undefined, token)).json()) as {
      lines: { label: string; for: string; amount: number }[];
    }
  ).lines;

const prices = (token: string, listingId: string, from: string, to: string) =>
  request('GET', `/listings/${listingId}/prices?from=${from}&to=${to}`, undefined, token).then(
    response => response.json() as Promise<{ date: string; nightlyPrice: number }[]>,
  );

describe('The nightly prices of many nights', () => {
  it('sets each night given, and a night not given keeps its nightly price', async () => {
    const host = await account('host-nightly-1@example.com', ['host']);
    const id = await listing(host);

    const set = await command(
      'PUT',
      `/listings/${id}/prices`,
      {
        prices: [
          { date: '2027-03-12', nightlyPrice: 15000 },
          { date: '2027-03-11', nightlyPrice: 9000 },
        ],
      },
      host,
    );
    expect(set.status).toBe('SUCCESS');

    expect(await prices(host, id, '2027-03-10', '2027-03-14')).toEqual([
      { date: '2027-03-10', nightlyPrice: 10000 },
      { date: '2027-03-11', nightlyPrice: 9000 },
      { date: '2027-03-12', nightlyPrice: 15000 },
      { date: '2027-03-13', nightlyPrice: 10000 },
    ]);
  });

  it('refuses the whole change for one night that is past, given twice or below the floor', async () => {
    const host = await account('host-nightly-2@example.com', ['host']);
    const id = await listing(host);

    const past = await command(
      'PUT',
      `/listings/${id}/prices`,
      {
        prices: [
          { date: '2027-03-11', nightlyPrice: 9000 },
          { date: '2020-01-01', nightlyPrice: 9000 },
        ],
      },
      host,
    );
    expect(past.status).toBe('ERROR');

    const twice = await command(
      'PUT',
      `/listings/${id}/prices`,
      {
        prices: [
          { date: '2027-03-11', nightlyPrice: 9000 },
          { date: '2027-03-11', nightlyPrice: 8000 },
        ],
      },
      host,
    );
    expect(twice.status).toBe('ERROR');

    const floor = await command(
      'PUT',
      `/listings/${id}/prices`,
      {
        prices: [
          { date: '2027-03-11', nightlyPrice: 9000 },
          { date: '2027-03-12', nightlyPrice: 99 },
        ],
      },
      host,
    );
    expect(floor.status).toBe('ERROR');

    expect(await prices(host, id, '2027-03-11', '2027-03-13')).toEqual([
      { date: '2027-03-11', nightlyPrice: 10000 },
      { date: '2027-03-12', nightlyPrice: 10000 },
    ]);
  });

  it('is refused for anyone but the host, and for a body of the wrong shape it is a 400', async () => {
    const host = await account('host-nightly-3@example.com', ['host']);
    const someoneElse = await account('someone-nightly-3@example.com', ['host']);
    const id = await listing(host);
    const one = [{ date: '2027-03-11', nightlyPrice: 9000 }];

    expect((await command('PUT', `/listings/${id}/prices`, { prices: one }, someoneElse)).status).toBe('ERROR');
    expect((await request('PUT', `/listings/${id}/prices`, { prices: 'many' }, host)).status).toBe(400);
  });

  it('keeps the prices of a quote given before, and the quote after it shows the new prices', async () => {
    const host = await account('host-nightly-4@example.com', ['host']);
    const traveller = await account('traveller-nightly-4@example.com', ['traveller']);
    const id = await listing(host);

    const before = await ask(traveller, id, '2027-03-11', '2027-03-13', 2);
    expect(before.status).toBe('SUCCESS');

    await command('PUT', `/listings/${id}/prices`, { prices: [{ date: '2027-03-11', nightlyPrice: 20000 }] }, host);

    expect((await linesOf(before.result!.id, traveller))[0]).toEqual({ label: 'Nights', for: 'host', amount: 20000 });

    const after = await ask(traveller, id, '2027-03-11', '2027-03-13', 2);
    expect((await linesOf(after.result!.id, traveller))[0]).toEqual({ label: 'Nights', for: 'host', amount: 30000 });
  });
});
