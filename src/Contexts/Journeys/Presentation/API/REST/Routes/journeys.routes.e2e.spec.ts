import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Journeys over HTTP (ADR 195, storm book-accommodation-journey), behind the JOURNEYS switch (ADR 196): with it on, a signed-in
 * account starts a journey, reads it, changes its constraints and sees its revision rise, abandons it and is refused a second time;
 * another account finds nothing, and nobody signed in is refused 401. With it off, the routes answer 404 as any unknown route.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ journeys: true });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string, base = api) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: { id: string; revision?: number } };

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

async function account(email: string): Promise<{ id: string; token: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  expect((await settled(((await accepted.json()) as { operationId: string }).operationId)).status).toBe('SUCCESS');
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { id: me.id, token };
}

type JourneyView = {
  id: string;
  kind: string;
  revision: number;
  status: string;
  constraints: {
    place: { label: string; latitude: number | null; longitude: number | null } | null;
    dates: { checkIn: string; checkOut: string } | null;
    party: { adults: number; children: number } | null;
    budget: { amount: number; currency: string; basis: string | null; feesIncluded: boolean | null } | null;
  };
  startedAt: string;
  changedAt: string;
};

describe('Journeys over HTTP, the switch on', () => {
  it('starts, reads, changes and abandons a journey, its revision rising with each change of constraints', async () => {
    const traveller = await account(`journey-${Date.now()}@example.com`);

    const started = await command(
      'POST',
      '/journeys',
      {
        place: { label: 'Biarritz', latitude: 43.48, longitude: -1.56 },
        party: { adults: 2 },
        budget: { amount: 15000, currency: 'EUR' },
      },
      traveller.token,
    );
    expect(started.status).toBe('SUCCESS');
    const id = started.result!.id;

    const read = await request('GET', `/journeys/${id}`, undefined, traveller.token);
    expect(read.status).toBe(200);
    const journey = (await read.json()) as JourneyView;
    expect(journey).toMatchObject({
      id,
      kind: 'BookAccommodation',
      revision: 1,
      status: 'open',
      constraints: {
        place: { label: 'Biarritz', latitude: 43.48, longitude: -1.56 },
        dates: null,
        party: { adults: 2, children: 0 },
        budget: { amount: 15000, currency: 'EUR', basis: null, feesIncluded: null },
      },
    });
    expect(journey.changedAt).toBe(journey.startedAt);

    const changed = await command(
      'PATCH',
      `/journeys/${id}/constraints`,
      {
        dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' },
        budget: { amount: 15000, currency: 'EUR', basis: 'night', feesIncluded: true },
        place: null,
      },
      traveller.token,
    );
    expect(changed).toMatchObject({ status: 'SUCCESS', result: { id, revision: 2 } });
    const after = (await (await request('GET', `/journeys/${id}`, undefined, traveller.token)).json()) as JourneyView;
    expect(after).toMatchObject({
      revision: 2,
      constraints: {
        place: null,
        dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' },
        party: { adults: 2, children: 0 },
        budget: { basis: 'night', feesIncluded: true },
      },
    });

    const refused = await command('PATCH', `/journeys/${id}/constraints`, { party: { adults: 0 } }, traveller.token);
    expect(refused).toMatchObject({ status: 'ERROR', error: 'InvalidJourneyParty' });

    const second = await command('POST', '/journeys', {}, traveller.token);
    const mine = (await (await request('GET', '/journeys/mine', undefined, traveller.token)).json()) as JourneyView[];
    expect(mine.map(each => each.id)).toEqual([second.result!.id, id]);

    expect((await command('POST', `/journeys/${id}/abandon`, undefined, traveller.token)).status).toBe('SUCCESS');
    const abandoned = (await (
      await request('GET', `/journeys/${id}`, undefined, traveller.token)
    ).json()) as JourneyView;
    expect(abandoned).toMatchObject({ status: 'abandoned', revision: 2 });

    expect(await command('POST', `/journeys/${id}/abandon`, undefined, traveller.token)).toMatchObject({
      status: 'ERROR',
      error: 'JourneyNotOpen',
    });
    expect(
      await command('PATCH', `/journeys/${id}/constraints`, { party: { adults: 3 } }, traveller.token),
    ).toMatchObject({ status: 'ERROR', error: 'JourneyNotOpen' });
  });

  it('answers another account as if the journey were not there, and nobody signed in 401', async () => {
    const owner = await account(`journey-owner-${Date.now()}@example.com`);
    const stranger = await account(`journey-stranger-${Date.now()}@example.com`);
    const id = (await command('POST', '/journeys', { party: { adults: 1 } }, owner.token)).result!.id;

    expect((await request('GET', `/journeys/${id}`, undefined, stranger.token)).status).toBe(404);
    expect((await request('GET', '/journeys/no-such-journey', undefined, owner.token)).status).toBe(404);
    expect(await command('PATCH', `/journeys/${id}/constraints`, { party: null }, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotFound',
    });
    expect(await command('POST', `/journeys/${id}/abandon`, undefined, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotFound',
    });
    expect(
      ((await (await request('GET', '/journeys/mine', undefined, stranger.token)).json()) as JourneyView[]).length,
    ).toBe(0);

    expect((await request('POST', '/journeys', {})).status).toBe(401);
    expect((await request('PATCH', `/journeys/${id}/constraints`, {})).status).toBe(401);
    expect((await request('POST', `/journeys/${id}/abandon`)).status).toBe(401);
    expect((await request('GET', `/journeys/${id}`)).status).toBe(401);
    expect((await request('GET', '/journeys/mine')).status).toBe(401);
  });

  it('refuses 400 a body of the wrong shape, before anything runs', async () => {
    const traveller = await account(`journey-shape-${Date.now()}@example.com`);
    expect((await request('POST', '/journeys', { party: { adults: 'two' } }, traveller.token)).status).toBe(400);
  });
});

describe('Journeys over HTTP, the switch off', () => {
  it('answers 404 as for any unknown route', async () => {
    const off = await createApplication({ journeys: false });
    await off.start(0);
    try {
      const response = await request('POST', '/journeys', {}, undefined, `${off.address}/${off.apiPrefix}`);
      expect(response.status).toBe(404);
    } finally {
      await off.stop();
    }
  });
});
