import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The host's calendar over HTTP: the host blocks and frees nights and sets the stay limits; anyone reads the calendar
 * of a published listing; the search keeps to both. Every change is a command, followed to its outcome.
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

/** Drafts a published listing in Lisbon, which takes two guests, and returns its id. */
async function publishedListing(token: string): Promise<string> {
  const drafted = await command(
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
    token,
  );
  const id = drafted.result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

const calendar = async (id: string, from: string, to: string) =>
  (await (await request('GET', `/listings/${id}/calendar?from=${from}&to=${to}`)).json()) as {
    date: string;
    available: boolean;
  }[];

const found = async (query: string) =>
  (await (await request('GET', `/listings?city=Lisbon&guests=2&${query}`)).json()) as { id: string }[];

describe('The host calendar', () => {
  it('blocks nights, which then cannot be found for a stay that takes one, and frees them again', async () => {
    const host = await account('host-calendar-1@example.com', ['host']);
    const id = await publishedListing(host);

    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-03' }, host)).status,
    ).toBe('SUCCESS');

    expect(await calendar(id, '2027-03-01', '2027-03-04')).toEqual([
      { date: '2027-03-01', available: false, source: null },
      { date: '2027-03-02', available: false, source: null },
      { date: '2027-03-03', available: true, source: null },
    ]);
    expect((await found('checkIn=2027-03-02&checkOut=2027-03-03')).map(l => l.id)).not.toContain(id);
    expect((await found('checkIn=2027-03-03&checkOut=2027-03-04')).map(l => l.id)).toContain(id);

    expect(
      (await command('POST', `/listings/${id}/unblock`, { from: '2027-03-01', to: '2027-03-03' }, host)).status,
    ).toBe('SUCCESS');
    expect((await calendar(id, '2027-03-01', '2027-03-03')).every(night => night.available)).toBe(true);
    expect((await found('checkIn=2027-03-01&checkOut=2027-03-02')).map(l => l.id)).toContain(id);
  });

  it('refuses a range that makes no sense as the operation error, and a block by someone who is not the host', async () => {
    const host = await account('host-calendar-2@example.com', ['host']);
    const traveller = await account('traveller-calendar-2@example.com', ['traveller']);
    const id = await publishedListing(host);

    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-03-05', to: '2027-03-05' }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2027-03-01', to: '2027-03-02' }, traveller)).status,
    ).toBe('ERROR');
    expect((await calendar(id, '2027-03-01', '2027-03-02'))[0].available).toBe(true);
  });

  it('sets the stay limits, which the listing shows and the search keeps to', async () => {
    const host = await account('host-calendar-3@example.com', ['host']);
    const id = await publishedListing(host);

    const before = (await (await request('GET', `/listings/${id}`, undefined, host)).json()) as {
      minNights: number;
      maxNights: number;
    };
    expect([before.minNights, before.maxNights]).toEqual([1, 365]);

    expect((await command('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 5 }, host)).status).toBe(
      'SUCCESS',
    );
    const after = (await (await request('GET', `/listings/${id}`, undefined, host)).json()) as {
      minNights: number;
      maxNights: number;
    };
    expect([after.minNights, after.maxNights]).toEqual([2, 5]);

    expect((await found('checkIn=2027-04-01&checkOut=2027-04-02')).map(l => l.id)).not.toContain(id);
    expect((await found('checkIn=2027-04-01&checkOut=2027-04-03')).map(l => l.id)).toContain(id);
    expect((await found('checkIn=2027-04-01&checkOut=2027-04-07')).map(l => l.id)).not.toContain(id);

    expect((await command('PUT', `/listings/${id}/stay-limits`, { minNights: 6, maxNights: 5 }, host)).status).toBe(
      'ERROR',
    );
  });
});
