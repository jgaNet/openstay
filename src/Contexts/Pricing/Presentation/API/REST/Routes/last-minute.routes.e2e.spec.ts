import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host sets, on a listing, a last-minute discount: a percentage for the stays that start at most a number of days from today. The
 * largest discount a stay could take applies alone, as one line, named for it; a quote given before keeps the discount it showed.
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

/** A published listing in Lisbon at 100 euros a night, and returns its id. */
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

/** The day `days` from today, written YYYY-MM-DD, in UTC: the days the last-minute discount counts from. */
const dayFromToday = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests: number) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const linesOf = async (quoteId: string, token: string) =>
  (
    (await (await request('GET', `/quotes/${quoteId}`, undefined, token)).json()) as {
      lines: { label: string; for: string; amount: number }[];
    }
  ).lines;

describe('The last-minute discount of a listing', () => {
  it('is none until its host sets it, and then the listing shows it', async () => {
    const host = await account('host-last-minute-1@example.com', ['host']);
    const id = await listing(host);

    const before = (await (await request('GET', `/listings/${id}`)).json()) as { lastMinute: unknown };
    expect(before.lastMinute).toBeNull();

    const set = await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 15 }, host);
    expect(set.status).toBe('SUCCESS');

    const after = (await (await request('GET', `/listings/${id}`)).json()) as { lastMinute: unknown };
    expect(after.lastMinute).toEqual({ withinDays: 3, percent: 15 });
  });

  it('is refused for anyone but its host, and for a value out of its range', async () => {
    const host = await account('host-last-minute-2@example.com', ['host']);
    const someoneElse = await account('someone-last-minute-2@example.com', ['host']);
    const id = await listing(host);

    expect(
      (await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 15 }, someoneElse)).status,
    ).toBe('ERROR');
    expect((await command('PUT', `/listings/${id}/last-minute`, { withinDays: 0, percent: 15 }, host)).status).toBe(
      'ERROR',
    );
    expect((await command('PUT', `/listings/${id}/last-minute`, { withinDays: 31, percent: 15 }, host)).status).toBe(
      'ERROR',
    );
    expect((await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 51 }, host)).status).toBe(
      'ERROR',
    );
  });

  it('applies to a stay that starts within its days as one named line after the nights, and not to a later one', async () => {
    const host = await account('host-last-minute-3@example.com', ['host']);
    const traveller = await account('traveller-last-minute-3@example.com', ['traveller']);
    const id = await listing(host);
    await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 15 }, host);

    const soon = await ask(traveller, id, dayFromToday(2), dayFromToday(5), 2);
    expect(soon.status).toBe('SUCCESS');
    expect(await linesOf(soon.result!.id, traveller)).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Last-minute discount', for: 'host', amount: -4500 },
      { label: 'Cleaning fee', for: 'host', amount: 2000 },
      { label: 'Tourist tax', for: 'external', amount: expect.any(Number) },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);

    const later = await ask(traveller, id, dayFromToday(10), dayFromToday(13), 2);
    const labels = (await linesOf(later.result!.id, traveller)).map(line => line.label);
    expect(labels).not.toContain('Last-minute discount');
  });

  it('gives a stay the larger of its own discount and the last-minute one, as one line only', async () => {
    const host = await account('host-last-minute-4@example.com', ['host']);
    const traveller = await account('traveller-last-minute-4@example.com', ['traveller']);
    const id = await listing(host);
    await command('PUT', `/listings/${id}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host);

    await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 15 }, host);
    const larger = await ask(traveller, id, dayFromToday(1), dayFromToday(8), 2);
    expect((await linesOf(larger.result!.id, traveller)).filter(line => line.label.includes('discount'))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -10500 },
    ]);

    await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 5 }, host);
    const smaller = await ask(traveller, id, dayFromToday(1), dayFromToday(8), 2);
    expect((await linesOf(smaller.result!.id, traveller)).filter(line => line.label.includes('discount'))).toEqual([
      { label: 'Weekly discount', for: 'host', amount: -7000 },
    ]);
  });

  it('keeps the discount a quote showed when the host changes it afterwards', async () => {
    const host = await account('host-last-minute-5@example.com', ['host']);
    const traveller = await account('traveller-last-minute-5@example.com', ['traveller']);
    const id = await listing(host);
    await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 15 }, host);

    const given = await ask(traveller, id, dayFromToday(2), dayFromToday(5), 2);
    const before = await linesOf(given.result!.id, traveller);

    await command('PUT', `/listings/${id}/last-minute`, { withinDays: 3, percent: 40 }, host);
    expect(await linesOf(given.result!.id, traveller)).toEqual(before);
  });
});
