import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The indexes the job that writes the site's pages reads (ADR 136, the indexable-pages storm): every listing the search shows,
 * wherever it is; anyone reads it. The establishments' index is held with the hotels' routes.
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

/** Follows an operation to its outcome, as the one who sent it may. */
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

/** Sends a command and follows it to its outcome, which must be a success. */
async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function host(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Drafts a listing, and publishes it unless `published` is false. Returns its id. */
async function listing(
  token: string,
  overrides: { city?: string; capacity?: number; nightlyPrice?: number; published?: boolean } = {},
): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A place',
      city: overrides.city ?? 'Lisbon',
      capacity: overrides.capacity ?? 2,
      nightlyPrice: overrides.nightlyPrice ?? 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  const id = drafted.result!.id;
  if (overrides.published !== false) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

type Entry = { id: string; title: string; city: string; country: string; rating: unknown };

describe('the listing index (ADR 136)', () => {
  it('answers every listing the search shows, wherever it is, and none that it leaves out', async () => {
    const token = await host(`index-${Date.now()}@example.com`);
    const shown = await listing(token, { city: 'Porto' });
    const elsewhere = await listing(token, { city: 'Faro' });
    const draft = await listing(token, { city: 'Porto', published: false });
    const unlisted = await listing(token, { city: 'Porto' });
    await command('PUT', `/listings/${unlisted}/visibility`, { visibility: 'unlisted' }, token);

    const response = await request('GET', '/listing-index');
    expect(response.status).toBe(200);
    const index = (await response.json()) as Entry[];
    const ids = index.map(each => each.id);
    expect(ids).toEqual(expect.arrayContaining([shown, elsewhere]));
    expect(ids).not.toContain(draft);
    expect(ids).not.toContain(unlisted);
    expect(index.find(each => each.id === shown)).toEqual({
      id: shown,
      title: 'A place',
      city: 'Porto',
      country: expect.any(String),
      rating: null,
    });
  });
});
