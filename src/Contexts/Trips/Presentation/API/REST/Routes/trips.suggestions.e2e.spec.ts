import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Visits proposed to a trip's members over HTTP (ADR 189): they wait in the trip, with their reason and who proposed them, until a
 * member keeps one (it becomes a visit, on the day chosen when it had none) or passes it.
 */
let app: FastifyApplication;
let api: string;

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const after = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createApplication({ dataTourismeApiKey: '', dataTourismeFilesUrl: '' });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string; ids: string[] }; error?: string };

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
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type TripRead = {
  stages: { id: string }[];
  visits: { title: string; day: string }[];
  suggestions: { id: string; title: string; day: string | null; reason: string; assistant: string | null }[];
};

describe('Trips: visits proposed', () => {
  it('keeps proposals in the trip until a member keeps or passes them', async () => {
    const token = await account(`suggest-${Date.now()}@example.com`);
    const stranger = await account(`suggest-stranger-${Date.now()}@example.com`);
    const created = await command(
      'POST',
      '/trips',
      {
        name: 'Loire',
        from: today,
        to: after(3),
        stages: [{ place: { name: 'Nantes', lat: 47.218, lng: -1.554 }, checkIn: today, checkOut: after(3) }],
      },
      token,
    );
    const tripId = created.result!.id;
    const read = async () => (await (await request('GET', `/trips/${tripId}`, undefined, token)).json()) as TripRead;
    const stageId = (await read()).stages[0].id;

    expect((await request('POST', `/trips/${tripId}/suggestions`, { suggestions: [] })).status).toBe(401);
    expect((await request('POST', `/trips/${tripId}/suggestions`, {}, token)).status).toBe(400);
    const proposed = await command(
      'POST',
      `/trips/${tripId}/suggestions`,
      {
        suggestions: [
          { stageId, title: 'Les Machines de l’île', reason: 'The elephant walks today', day: after(1) },
          { stageId, title: 'Passage Pommeraye', kind: 'culture', reason: 'A gem of a covered passage' },
        ],
      },
      token,
    );
    expect(proposed.status).toBe('SUCCESS');
    const outside = await command(
      'POST',
      `/trips/${tripId}/suggestions`,
      { suggestions: [{ stageId, title: 'Later', reason: 'R', day: after(9) }] },
      token,
    );
    expect(outside).toMatchObject({ status: 'ERROR', error: 'SuggestionOutsideStage' });
    expect(
      await command(
        'POST',
        `/trips/${tripId}/suggestions`,
        { suggestions: [{ stageId, title: 'X', reason: 'R' }] },
        stranger,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'NotATripMember' });

    const [machines, passage] = (await read()).suggestions;
    expect([machines, passage].map(s => [s.title, s.day, s.assistant])).toEqual([
      ['Les Machines de l’île', after(1), null],
      ['Passage Pommeraye', null, null],
    ]);

    // Kept with no body, on its own day; the one with no day needs one.
    expect((await command('POST', `/trips/${tripId}/suggestions/${machines.id}/keep`, undefined, token)).status).toBe(
      'SUCCESS',
    );
    expect(await command('POST', `/trips/${tripId}/suggestions/${passage.id}/keep`, {}, token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidVisit',
    });
    expect(
      (await command('POST', `/trips/${tripId}/suggestions/${passage.id}/keep`, { day: after(2) }, token)).status,
    ).toBe('SUCCESS');
    const after2 = await read();
    expect(after2.suggestions).toEqual([]);
    expect(after2.visits.map(v => [v.title, v.day])).toEqual([
      ['Les Machines de l’île', after(1)],
      ['Passage Pommeraye', after(2)],
    ]);

    const again = await command(
      'POST',
      `/trips/${tripId}/suggestions`,
      { suggestions: [{ stageId, title: 'Rain museum', reason: 'For a rainy day' }] },
      token,
    );
    expect(
      (await command('POST', `/trips/${tripId}/suggestions/${again.result!.ids[0]}/pass`, undefined, token)).status,
    ).toBe('SUCCESS');
    expect((await read()).suggestions).toEqual([]);
    expect(
      await command('POST', `/trips/${tripId}/suggestions/${again.result!.ids[0]}/pass`, undefined, token),
    ).toMatchObject({ status: 'ERROR', error: 'NotFound' });
  });
});
