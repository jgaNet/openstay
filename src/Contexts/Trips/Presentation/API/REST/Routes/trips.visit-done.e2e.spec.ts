import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A visit marked done over HTTP: a member validates a step of the day, or un-validates it, and every member reads it on the trip and
 * on the trip now; anyone else is refused, and a visit the trip does not have is not found.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ dataTourismeApiKey: '', dataTourismeFilesUrl: '' });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: { id: string; ids?: string[] } };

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

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Visits = { visits: { id: string; title: string; done: boolean }[] };
const read = async (path: string, token: string) =>
  (await (await request('GET', path, undefined, token)).json()) as Visits;
const doneOf = (body: Visits) => body.visits.map(v => [v.title, v.done]);

describe('Trips: a visit marked done', () => {
  it('is validated and un-validated by a member, read by every member on the trip and now, refused to anyone else', async () => {
    const owner = await account(`done-owner-${Date.now()}@example.com`);
    const companion = await account(`done-companion-${Date.now()}@example.com`);
    const stranger = await account(`done-stranger-${Date.now()}@example.com`);
    const created = await command('POST', '/trips', { name: 'Lakes', from: today, to: after(2) }, owner);
    expect(created.status).toBe('SUCCESS');
    const tripId = created.result!.id;
    const { invitation } = (await (await request('GET', `/trips/${tripId}`, undefined, owner)).json()) as {
      invitation: string;
    };
    expect((await request('POST', `/trip-invitations/${invitation}/join`, undefined, companion)).status).toBe(200);
    const added = await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [
          { title: 'Pencil museum', day: today, time: '10:00' },
          { title: 'Boat', day: today, time: '15:00' },
        ],
      },
      owner,
    );
    const [museum] = added.result!.ids as string[];

    // Not done when added.
    expect(doneOf(await read(`/trips/${tripId}`, companion))).toEqual([
      ['Pencil museum', false],
      ['Boat', false],
    ]);

    // The companion validates the museum: the owner reads it on the trip, and on the trip now.
    const marked = await command('PUT', `/trips/${tripId}/visits/${museum}/done`, { done: true }, companion);
    expect(marked).toMatchObject({ status: 'SUCCESS', result: { id: museum } });
    expect(doneOf(await read(`/trips/${tripId}`, owner))).toEqual([
      ['Pencil museum', true],
      ['Boat', false],
    ]);
    expect(doneOf(await read(`/trips/${tripId}/now`, owner))).toEqual([
      ['Pencil museum', true],
      ['Boat', false],
    ]);
    // Said again, nothing changes; un-validated, it is not done any more.
    expect((await command('PUT', `/trips/${tripId}/visits/${museum}/done`, { done: true }, owner)).status).toBe(
      'SUCCESS',
    );
    expect((await command('PUT', `/trips/${tripId}/visits/${museum}/done`, { done: false }, owner)).status).toBe(
      'SUCCESS',
    );
    expect(doneOf(await read(`/trips/${tripId}`, companion))).toEqual([
      ['Pencil museum', false],
      ['Boat', false],
    ]);

    // The shape at the transport; who may and which visit, in the trip.
    expect((await request('PUT', `/trips/${tripId}/visits/${museum}/done`, { done: 'yes' }, owner)).status).toBe(400);
    expect((await request('PUT', `/trips/${tripId}/visits/${museum}/done`, {}, owner)).status).toBe(400);
    expect((await request('PUT', `/trips/${tripId}/visits/${museum}/done`, { done: true })).status).toBe(401);
    expect((await command('PUT', `/trips/${tripId}/visits/${museum}/done`, { done: true }, stranger)).error).toBe(
      'NotATripMember',
    );
    expect((await command('PUT', `/trips/${tripId}/visits/nope/done`, { done: true }, owner)).error).toBe('NotFound');
  });
});
