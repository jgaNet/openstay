import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host blocks the same nights in several of their listings in one request: every listing named is blocked, or none is.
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
    if (record.status !== 'PENDING' && record.status !== 'SENT') return record;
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

describe('Bulk calendar: POST /v1/hosts/me/block', () => {
  it('blocks the same nights in every listing named, in one request', async () => {
    const host = await account('bulk-calendar-1@example.com', ['host']);
    const first = await publishedListing(host);
    const second = await publishedListing(host);

    const outcome = await command(
      'POST',
      '/hosts/me/block',
      { listingIds: [first, second], from: '2027-04-01', to: '2027-04-03' },
      host,
    );
    expect(outcome.status).toBe('SUCCESS');

    for (const id of [first, second]) {
      expect(await calendar(id, '2027-04-01', '2027-04-03')).toEqual([
        { date: '2027-04-01', available: false },
        { date: '2027-04-02', available: false },
      ]);
    }
  });

  it('changes none of the listings when one of them is not the caller’s, or does not exist', async () => {
    const host = await account('bulk-calendar-2@example.com', ['host']);
    const other = await account('bulk-calendar-3@example.com', ['host']);
    const mine = await publishedListing(host);
    const theirs = await publishedListing(other);

    expect(
      (
        await command(
          'POST',
          '/hosts/me/block',
          { listingIds: [mine, theirs], from: '2027-05-01', to: '2027-05-02' },
          host,
        )
      ).status,
    ).toBe('ERROR');
    expect(
      (
        await command(
          'POST',
          '/hosts/me/block',
          { listingIds: [mine, 'no-such-listing'], from: '2027-05-01', to: '2027-05-02' },
          host,
        )
      ).status,
    ).toBe('ERROR');

    expect((await calendar(mine, '2027-05-01', '2027-05-02'))[0].available).toBe(true);
    expect((await calendar(theirs, '2027-05-01', '2027-05-02'))[0].available).toBe(true);
  });

  it('refuses a request that names no listing, as the operation error', async () => {
    const host = await account('bulk-calendar-4@example.com', ['host']);
    expect(
      (await command('POST', '/hosts/me/block', { listingIds: [], from: '2027-06-01', to: '2027-06-02' }, host)).status,
    ).toBe('ERROR');
  });
});
