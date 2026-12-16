import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Experiences over HTTP (ADR 154, ADR 155, the experience-catalog storm), against a real PostgreSQL: an account drafts an experience,
 * describes it, places it, sets its access and publishes it; anyone finds it near its place and reads it, while a draft stays its
 * organiser side's. An organisation's experience is changed by its owner and managers, read but never changed by its viewers.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({});
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

const read = async <T>(path: string, token?: string): Promise<{ status: number; body: T }> => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as T };
};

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

let accounts = 0;
async function account(roles: string[] = ['host']): Promise<{ token: string; email: string }> {
  const email = `experiences-${++accounts}-${Date.now()}@example.com`;
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return { token: ((await login.json()) as { token: string }).token, email };
}

/** A point of the sea front, moved east by `km` kilometres, each search's own so that suites never meet. */
let places = 0;
function placeAt(base: { latitude: number; longitude: number }, km = 0) {
  return {
    latitude: base.latitude,
    longitude: base.longitude + km / (111.195 * Math.cos((base.latitude * Math.PI) / 180)),
    address: 'Quai Duperré',
    city: 'La Rochelle',
    country: 'FR',
    timeZone: 'Europe/Paris',
  };
}
const nowhere = () => ({ latitude: 10 + ++places * 0.5, longitude: 20 + (Date.now() % 1000) / 100 });

const description = (title: string, categories = ['nature', 'sport']) => ({
  defaultLanguage: 'fr',
  title,
  description: 'Deux heures autour du Vieux-Port',
  categories,
});

/** An experience drafted by `token` (for `organisationId` when given), described, placed and given free access: its id. */
async function ready(
  token: string,
  where: ReturnType<typeof placeAt>,
  {
    title = 'Balade en kayak',
    categories = ['nature', 'sport'],
    organisationId = undefined as string | undefined,
  } = {},
): Promise<string> {
  const drafted = await command('POST', '/experiences', organisationId ? { organisationId } : {}, token);
  expect(drafted.status).toBe('SUCCESS');
  const id = drafted.result!.id as string;
  expect((await command('PUT', `/experiences/${id}`, description(title, categories), token)).status).toBe('SUCCESS');
  expect((await command('PUT', `/experiences/${id}/location`, where, token)).status).toBe('SUCCESS');
  expect((await command('PUT', `/experiences/${id}/access`, { mode: 'free' }, token)).status).toBe('SUCCESS');
  return id;
}

type Card = { id: string; title: string; distanceKm: number; accessMode: string; categories: string[] };
type Page = { experiences: Card[]; nextCursor: string | null };

describe('Experiences over HTTP (the experience-catalog storm)', () => {
  it('drafts, describes, places, sets the access of and publishes an experience; anyone then finds and reads it', async () => {
    const organiser = await account();
    const base = nowhere();
    const drafted = await command('POST', '/experiences', undefined, organiser.token);
    expect(drafted.status).toBe('SUCCESS');
    const id = drafted.result!.id as string;

    expect(await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperienceDescriptionMissing',
    });
    expect((await command('PUT', `/experiences/${id}`, description('Balade en kayak'), organiser.token)).status).toBe(
      'SUCCESS',
    );
    expect((await command('PUT', `/experiences/${id}/location`, placeAt(base), organiser.token)).status).toBe(
      'SUCCESS',
    );
    expect(await command('PUT', `/experiences/${id}/access`, { mode: 'external' }, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'BookingAddressMissing',
    });
    expect(
      (
        await command(
          'PUT',
          `/experiences/${id}/access`,
          { mode: 'external', bookingUrl: 'https://kayak.example/book' },
          organiser.token,
        )
      ).status,
    ).toBe('SUCCESS');
    expect((await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).status).toBe('SUCCESS');
    expect(await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperienceCannotBePublished',
    });

    const anyone = await read<Record<string, unknown>>(`/experiences/${id}`);
    expect(anyone.status).toBe(200);
    expect(anyone.body).toMatchObject({
      id,
      organisationId: null,
      status: 'published',
      defaultLanguage: 'fr',
      title: 'Balade en kayak',
      categories: ['nature', 'sport'],
      location: { city: 'La Rochelle', country: 'FR', timeZone: 'Europe/Paris' },
      access: { mode: 'external', bookingUrl: 'https://kayak.example/book' },
    });

    const found = await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5`);
    expect(found.status).toBe(200);
    expect(found.body).toEqual({
      experiences: [
        {
          id,
          title: 'Balade en kayak',
          categories: ['nature', 'sport'],
          city: 'La Rochelle',
          country: 'FR',
          accessMode: 'external',
          distanceKm: 0,
        },
      ],
      nextCursor: null,
    });
    expect((await read<{ experiences: Card[] }>('/my/experiences', organiser.token)).body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, status: 'published' })]),
    );
  });

  it('refuses each value the domain refuses as the operation’s error, by its rule, and a body of the wrong shape at once', async () => {
    const organiser = await account();
    const id = (await command('POST', '/experiences', {}, organiser.token)).result!.id as string;
    expect(
      await command('PUT', `/experiences/${id}`, description('Kayak', ['beaches']), organiser.token),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidCategories' });
    expect(
      await command(
        'PUT',
        `/experiences/${id}/location`,
        { ...placeAt(nowhere()), timeZone: 'Paris' },
        organiser.token,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidTimeZone' });
    expect(await command('PUT', `/experiences/${id}/access`, { mode: 'akoste' }, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'UnknownAccessMode',
    });
    expect(
      (await request('PUT', `/experiences/${id}`, { ...description('Kayak'), categories: 'nature' }, organiser.token))
        .status,
    ).toBe(400);
    expect((await request('POST', '/experiences', {})).status).toBe(401);
    expect((await read('/my/experiences')).status).toBe(401);
  });

  it('keeps a draft to its organiser: anyone else reads that there is none, and an account that is not its organiser changes nothing', async () => {
    const organiser = await account();
    const stranger = await account();
    const base = nowhere();
    const id = await ready(organiser.token, placeAt(base));

    expect((await read(`/experiences/${id}`, organiser.token)).status).toBe(200);
    expect((await read(`/experiences/${id}`, stranger.token)).status).toBe(404);
    expect((await read(`/experiences/${id}`)).status).toBe(404);
    expect((await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}`)).body.experiences).toEqual([]);
    expect((await read<unknown[]>('/my/experiences', stranger.token)).body).toEqual([]);

    expect(await command('PUT', `/experiences/${id}`, description('Pris'), stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect(await command('POST', `/experiences/${id}/publish`, undefined, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect((await read<{ status: string }>(`/experiences/${id}`, organiser.token)).body.status).toBe('draft');
  });

  it('finds the published experiences within the radius, the nearest first, by category and page by page', async () => {
    const organiser = await account();
    const base = nowhere();
    const near = await ready(organiser.token, placeAt(base, 1), { title: 'Near', categories: ['culture'] });
    const middle = await ready(organiser.token, placeAt(base, 3), { title: 'Middle' });
    const far = await ready(organiser.token, placeAt(base, 8), { title: 'Far', categories: ['culture', 'family'] });
    const outside = await ready(organiser.token, placeAt(base, 30), { title: 'Outside' });
    for (const id of [near, middle, far, outside]) {
      expect((await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).status).toBe('SUCCESS');
    }

    const at = `lat=${base.latitude}&lng=${base.longitude}`;
    const all = (await read<Page>(`/experiences?${at}&radiusKm=10`)).body;
    expect(all.experiences.map(card => card.title)).toEqual(['Near', 'Middle', 'Far']);
    expect(all.experiences[0].distanceKm).toBeCloseTo(1, 1);

    expect((await read<Page>(`/experiences?${at}`)).body.experiences.map(card => card.id)).toEqual([near, middle, far]);
    expect((await read<Page>(`/experiences?${at}&radiusKm=50`)).body.experiences.map(card => card.id)).toContain(
      outside,
    );
    expect(
      (await read<Page>(`/experiences?${at}&radiusKm=10&category=culture`)).body.experiences.map(card => card.id),
    ).toEqual([near, far]);

    const first = (await read<Page>(`/experiences?${at}&radiusKm=10&limit=2`)).body;
    expect(first.experiences.map(card => card.id)).toEqual([near, middle]);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = (
      await read<Page>(`/experiences?${at}&radiusKm=10&limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`)
    ).body;
    expect(second).toEqual({ experiences: [expect.objectContaining({ id: far })], nextCursor: null });

    for (const [query, error] of [
      ['lng=1', 'InvalidSearchPoint'],
      [`${at}&radiusKm=101`, 'InvalidRadius'],
      [`${at}&category=beaches`, 'InvalidSearchCategory'],
      [`${at}&limit=51`, 'InvalidLimit'],
      [`${at}&cursor=nonsense`, 'InvalidCursor'],
    ]) {
      expect(await read(`/experiences?${query}`)).toMatchObject({ status: 400, body: { error } });
    }
  });
});

describe('Accounts → Experiences', () => {
  it('lets the owner and a manager of the organisation Accounts made act on its experience, by the id it answered, and never a viewer', async () => {
    const owner = await account();
    const organisationId = (await command('POST', '/organisations', { name: 'Kayak La Rochelle' }, owner.token)).result!
      .id as string;
    const manager = await account();
    const viewer = await account();
    for (const [who, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      expect(
        (await command('POST', `/organisations/${organisationId}/members`, { email: who.email, role }, owner.token))
          .status,
      ).toBe('SUCCESS');
    }

    expect(await command('POST', '/experiences', { organisationId }, viewer.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    const base = nowhere();
    const id = await ready(manager.token, placeAt(base), { organisationId });
    expect((await read<{ organisationId: string }>(`/experiences/${id}`, owner.token)).body.organisationId).toBe(
      organisationId,
    );
    expect((await read(`/experiences/${id}`, viewer.token)).status).toBe(200);
    expect(await command('POST', `/experiences/${id}/publish`, undefined, viewer.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect((await command('PUT', `/experiences/${id}`, description('Kayak au couchant'), owner.token)).status).toBe(
      'SUCCESS',
    );
    expect((await command('POST', `/experiences/${id}/publish`, undefined, manager.token)).status).toBe('SUCCESS');
    expect((await read<{ title: string; status: string }>(`/experiences/${id}`)).body).toMatchObject({
      title: 'Kayak au couchant',
      status: 'published',
    });
    for (const who of [owner, manager, viewer]) {
      expect((await read<{ id: string }[]>('/my/experiences', who.token)).body.map(each => each.id)).toContain(id);
    }
  });
});
