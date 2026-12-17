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

/** An experience drafted by `token` (for `organisationId` when given), described, placed, given free access and priced free: its id. */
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
  expect((await command('PUT', `/experiences/${id}/price`, { free: true }, token)).status).toBe('SUCCESS');
  return id;
}

type Card = {
  id: string;
  title: string;
  distanceKm: number;
  accessMode: string;
  categories: string[];
  schedule: string;
};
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
    expect(await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperiencePriceMissing',
    });
    expect(
      (
        await command(
          'PUT',
          `/experiences/${id}/price`,
          { free: false, perAdult: 3500, perChild: 2000, currency: 'EUR' },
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
          language: 'fr',
          accessMode: 'external',
          price: { free: false, perAdult: 3500, perChild: 2000, currency: 'EUR', indicative: true },
          schedule: 'none',
          cover: null,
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

/** The day `days` days after today (the machine's day in UTC, as the server's clock runs with no offset), `YYYY-MM-DD`. */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()];

type Occurrence = { id: string; start: string; end: string; status: string; capacity: number | null; startsAt: string };

/** An experience drafted, described, placed, given free access and published by `token`: its id. */
async function publishedAt(token: string, where: ReturnType<typeof placeAt>, title: string): Promise<string> {
  const id = await ready(token, where, { title });
  expect((await command('POST', `/experiences/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

describe('When an experience takes place, over HTTP (the experience-catalog storm)', () => {
  it('schedules weekly occurrences, lists them, cancels one, and a search on dates finds it only on a scheduled one', async () => {
    const organiser = await account();
    const stranger = await account();
    const base = nowhere();
    const id = await publishedAt(organiser.token, placeAt(base), 'Concert du port');
    const first = day(10);

    const scheduled = await command(
      'POST',
      `/experiences/${id}/occurrences`,
      { start: `${first}T18:00`, end: `${first}T20:00`, capacity: 20, repeatWeeklyUntil: day(24) },
      organiser.token,
    );
    expect(scheduled.status).toBe('SUCCESS');
    const ids = scheduled.result!.ids as string[];
    expect(ids).toHaveLength(3);

    const listed = await read<Occurrence[]>(`/experiences/${id}/occurrences`);
    expect(listed.status).toBe(200);
    expect(listed.body.map(each => [each.id, each.start, each.end, each.status, each.capacity])).toEqual([
      [ids[0], `${first}T18:00`, `${first}T20:00`, 'scheduled', 20],
      [ids[1], `${day(17)}T18:00`, `${day(17)}T20:00`, 'scheduled', 20],
      [ids[2], `${day(24)}T18:00`, `${day(24)}T20:00`, 'scheduled', 20],
    ]);

    expect(await command('POST', `/occurrences/${ids[1]}/cancel`, undefined, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect((await command('POST', `/occurrences/${ids[1]}/cancel`, undefined, organiser.token)).status).toBe('SUCCESS');
    expect(await command('POST', `/occurrences/${ids[1]}/cancel`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'OccurrenceAlreadyCancelled',
    });
    expect((await read<Occurrence[]>(`/experiences/${id}/occurrences`)).body.map(each => each.status)).toEqual([
      'scheduled',
      'cancelled',
      'scheduled',
    ]);
    expect(
      (await read<{ nextOccurrences: Occurrence[] }>(`/experiences/${id}`)).body.nextOccurrences.map(each => each.id),
    ).toEqual([ids[0], ids[2]]);

    const on = async (from: string, to: string) =>
      (await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5&from=${from}&to=${to}`))
        .body.experiences;
    expect(await on(first, first)).toEqual([expect.objectContaining({ id, schedule: 'occurrences' })]);
    expect(await on(day(24), day(30))).toEqual([expect.objectContaining({ id })]);
    expect(await on(day(17), day(17))).toEqual([]);
    expect(await on(day(11), day(16))).toEqual([]);
    expect(await on(day(25), day(40))).toEqual([]);

    for (const [body, error] of [
      [{ start: `${day(200)}T18:00`, end: `${day(200)}T20:00` }, 'ScheduleTooFar'],
      [{ start: `${first}T18:00`, end: `${first}T17:00` }, 'EndBeforeStart'],
      [{ start: `${day(-2)}T18:00`, end: `${day(-2)}T20:00` }, 'OccurrenceInPast'],
      [{ start: `${first}T18:00`, end: `${first}T20:00`, repeatWeeklyUntil: day(400) }, 'TooManyOccurrences'],
    ] as const) {
      expect(await command('POST', `/experiences/${id}/occurrences`, body, organiser.token)).toMatchObject({
        status: 'ERROR',
        error,
      });
    }
    expect((await request('POST', `/experiences/${id}/occurrences`, { start: 10 }, organiser.token)).status).toBe(400);

    const at = `lat=${base.latitude}&lng=${base.longitude}`;
    for (const [query, error] of [
      [`${at}&from=${first}`, 'InvalidSearchDates'],
      [`${at}&from=${day(12)}&to=${first}`, 'InvalidSearchDates'],
      [`${at}&from=${first}&to=${day(42)}`, 'SearchDatesTooFarApart'],
    ]) {
      expect(await read(`/experiences?${query}`)).toMatchObject({ status: 400, body: { error } });
    }
  });

  it('keeps the occurrences of a draft to its organiser, and refuses a schedule before the experience is placed', async () => {
    const organiser = await account();
    const stranger = await account();
    const id = (await command('POST', '/experiences', {}, organiser.token)).result!.id as string;
    expect(
      await command(
        'POST',
        `/experiences/${id}/occurrences`,
        { start: `${day(5)}T10:00`, end: `${day(5)}T12:00` },
        organiser.token,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'ExperienceLocationMissing' });
    expect((await read(`/experiences/${id}/occurrences`, organiser.token)).status).toBe(200);
    expect((await read(`/experiences/${id}/occurrences`, stranger.token)).status).toBe(404);
    expect((await read(`/experiences/${id}/occurrences`)).status).toBe(404);
  });

  it('sets opening hours with a closed date: a search finds it on an open day only, never on the closed one', async () => {
    const organiser = await account();
    const stranger = await account();
    const base = nowhere();
    const id = await publishedAt(organiser.token, placeAt(base), 'Musée maritime');
    const closed = day(10);
    const open = weekdayOf(closed);

    expect(
      await command(
        'PUT',
        `/experiences/${id}/opening-hours`,
        { week: { [open]: [{ from: '10:00', to: '18:00' }] } },
        stranger.token,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'NotAnExperienceOrganiser' });
    for (const [body, error] of [
      [{ week: { [open]: [{ from: '18:00', to: '10:00' }] } }, 'InvalidOpeningHours'],
      [{ week: { [open]: [{ from: '22:00', to: '02:00' }] } }, 'InvalidOpeningHours'],
      [{ week: { [open]: [{ from: '10:00', to: '18:00' }] }, closedDates: ['2027-02-30'] }, 'InvalidClosedDates'],
    ] as const) {
      expect(await command('PUT', `/experiences/${id}/opening-hours`, body, organiser.token)).toMatchObject({
        status: 'ERROR',
        error,
      });
    }
    expect(
      (
        await command(
          'PUT',
          `/experiences/${id}/opening-hours`,
          { week: { [open]: [{ from: '10:00', to: '18:00' }] }, closedDates: [closed] },
          organiser.token,
        )
      ).status,
    ).toBe('SUCCESS');

    const read1 = (
      await read<{ openingHours: { week: Record<string, unknown[]>; closedDates: string[] } }>(`/experiences/${id}`)
    ).body;
    expect(read1.openingHours.week[open]).toEqual([{ from: '10:00', to: '18:00' }]);
    expect(read1.openingHours.closedDates).toEqual([closed]);

    const on = async (from: string, to: string) =>
      (await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5&from=${from}&to=${to}`))
        .body.experiences;
    expect(await on(closed, closed)).toEqual([]);
    expect(await on(day(11), day(16))).toEqual([]);
    expect(await on(day(17), day(17))).toEqual([expect.objectContaining({ id, schedule: 'opening-hours' })]);
    expect(await on(day(9), day(17))).toEqual([expect.objectContaining({ id })]);

    expect((await command('PUT', `/experiences/${id}/opening-hours`, { week: {} }, organiser.token)).status).toBe(
      'SUCCESS',
    );
    expect((await read<{ openingHours: unknown }>(`/experiences/${id}`)).body.openingHours).toBeNull();
    expect(await on(closed, closed)).toEqual([expect.objectContaining({ id, schedule: 'none' })]);
  });

  it('finds an experience with neither occurrences nor opening hours on every date, and reads back its best times', async () => {
    const organiser = await account();
    const stranger = await account();
    const base = nowhere();
    const id = await publishedAt(organiser.token, placeAt(base), 'Plage des Minimes');

    const times = [
      { from: '07:00', to: '09:00', crowd: 'quiet' },
      { months: [7, 8], from: '12:00', to: '17:00', crowd: 'busy' },
    ];
    expect(await command('PUT', `/experiences/${id}/best-times`, { times }, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect(
      await command(
        'PUT',
        `/experiences/${id}/best-times`,
        { times: [{ from: '07:00', to: '09:00', crowd: 'packed' }] },
        organiser.token,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidBestTimes' });
    expect((await command('PUT', `/experiences/${id}/best-times`, { times }, organiser.token)).status).toBe('SUCCESS');
    expect((await read<{ bestTimes: unknown[] }>(`/experiences/${id}`)).body.bestTimes).toEqual([
      { months: null, from: '07:00', to: '09:00', crowd: 'quiet' },
      { months: [7, 8], from: '12:00', to: '17:00', crowd: 'busy' },
    ]);

    for (const [from, to] of [
      [day(1), day(1)],
      [day(60), day(91)],
    ]) {
      expect(
        (await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5&from=${from}&to=${to}`))
          .body.experiences,
      ).toEqual([expect.objectContaining({ id, schedule: 'none' })]);
    }

    expect((await command('PUT', `/experiences/${id}/best-times`, { times: [] }, organiser.token)).status).toBe(
      'SUCCESS',
    );
    expect((await read<{ bestTimes: unknown[] }>(`/experiences/${id}`)).body.bestTimes).toEqual([]);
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

const readIn = async <T>(path: string, language: string, token?: string): Promise<{ status: number; body: T }> => {
  const response = await fetch(`${api}${path}`, {
    headers: { 'accept-language': language, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  return { status: response.status, body: (await response.json()) as T };
};

type Checklist = {
  experienceId: string;
  status: string;
  progress: { done: number; total: number };
  steps: { key: string; done: boolean; required: boolean }[];
  publishBlockers: { code: string; message: string }[];
};

describe('Translations, prices, the checklist and the life of an experience, over HTTP (the experience-catalog storm)', () => {
  it('translates an experience and reads it in the reader’s language, on its page, its card and the organiser’s list, else in its default', async () => {
    const organiser = await account();
    const base = nowhere();
    const id = await publishedAt(organiser.token, placeAt(base), 'Balade en kayak');

    const translate = (lang: string, body: unknown, token = organiser.token) =>
      command('PUT', `/experiences/${id}/translations/${lang}`, body, token);
    expect((await translate('en', { title: 'Kayak tour', description: 'Two hours round the Old Port' })).status).toBe(
      'SUCCESS',
    );
    expect(await translate('fr', { title: 'Kayak', description: 'Le port' })).toMatchObject({
      status: 'ERROR',
      error: 'TranslationInDefaultLanguage',
    });
    expect(await translate('english', { title: 'Kayak', description: 'Harbour' })).toMatchObject({
      status: 'ERROR',
      error: 'InvalidLanguage',
    });
    expect(await translate('de', { title: '', description: 'Hafen' })).toMatchObject({
      status: 'ERROR',
      error: 'InvalidTitle',
    });
    expect(await translate('de', { title: 'Kajak', description: 'Hafen' }, (await account()).token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect(
      (await request('PUT', `/experiences/${id}/translations/de`, { title: 'Kajak' }, organiser.token)).status,
    ).toBe(400);

    expect((await readIn<Record<string, unknown>>(`/experiences/${id}`, 'en-GB,en;q=0.9')).body).toMatchObject({
      defaultLanguage: 'fr',
      language: 'en',
      title: 'Kayak tour',
      description: 'Two hours round the Old Port',
      translations: ['en'],
    });
    expect((await readIn<Record<string, unknown>>(`/experiences/${id}`, 'de')).body).toMatchObject({
      language: 'fr',
      title: 'Balade en kayak',
      description: 'Deux heures autour du Vieux-Port',
    });
    expect((await read<Record<string, unknown>>(`/experiences/${id}`)).body).toMatchObject({
      language: 'fr',
      title: 'Balade en kayak',
    });
    const near = `/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5`;
    expect((await readIn<Page>(near, 'en')).body.experiences).toEqual([
      expect.objectContaining({ id, title: 'Kayak tour', language: 'en' }),
    ]);
    expect((await readIn<Page>(near, 'fr')).body.experiences).toEqual([
      expect.objectContaining({ id, title: 'Balade en kayak', language: 'fr' }),
    ]);
    expect((await readIn<{ id: string; title: string }[]>('/my/experiences', 'en', organiser.token)).body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, title: 'Kayak tour', language: 'en' })]),
    );

    // A translation in a language replaces the one it had.
    expect((await translate('en', { title: 'Kayaking', description: 'Round the harbour' })).status).toBe('SUCCESS');
    expect((await readIn<{ title: string }>(`/experiences/${id}`, 'en')).body.title).toBe('Kayaking');
  });

  it('prices experiences free or per person, reads the price as indicative, and searches the free ones or under a ceiling', async () => {
    const organiser = await account();
    const base = nowhere();
    const free = await publishedAt(organiser.token, placeAt(base, 1), 'Plage');
    const cheap = await publishedAt(organiser.token, placeAt(base, 2), 'Kayak');
    const dear = await publishedAt(organiser.token, placeAt(base, 3), 'Voilier');
    const pounds = await publishedAt(organiser.token, placeAt(base, 4), 'Sailing');
    const price = (id: string, body: unknown) => command('PUT', `/experiences/${id}/price`, body, organiser.token);
    expect((await price(cheap, { free: false, perAdult: 2000, perChild: 1000, currency: 'EUR' })).status).toBe(
      'SUCCESS',
    );
    expect((await price(dear, { free: false, perAdult: 9000, currency: 'EUR' })).status).toBe('SUCCESS');
    expect((await price(pounds, { free: false, perAdult: 1500, currency: 'GBP' })).status).toBe('SUCCESS');
    expect(await price(dear, { free: false, perAdult: 9000, currency: 'USD' })).toMatchObject({
      status: 'ERROR',
      error: 'UnknownCurrency',
    });
    expect(await price(dear, { free: false, perAdult: 0, currency: 'EUR' })).toMatchObject({
      status: 'ERROR',
      error: 'InvalidPrice',
    });
    expect((await request('PUT', `/experiences/${dear}/price`, { perAdult: 10 }, organiser.token)).status).toBe(400);
    expect((await request('PUT', `/experiences/${dear}/price`, { free: 'no' }, organiser.token)).status).toBe(400);

    expect((await read<{ price: unknown }>(`/experiences/${free}`)).body.price).toEqual({
      free: true,
      indicative: true,
    });
    expect((await read<{ price: unknown }>(`/experiences/${cheap}`)).body.price).toEqual({
      free: false,
      perAdult: 2000,
      perChild: 1000,
      currency: 'EUR',
      indicative: true,
    });
    expect((await read<{ price: unknown }>(`/experiences/${dear}`)).body.price).toMatchObject({ perChild: null });

    const at = `lat=${base.latitude}&lng=${base.longitude}&radiusKm=10`;
    const ids = async (query: string) =>
      (await read<Page>(`/experiences?${at}${query}`)).body.experiences.map(card => card.id);
    expect(await ids('')).toEqual([free, cheap, dear, pounds]);
    expect(await ids('&free=true')).toEqual([free]);
    expect(await ids('&maxPrice=5000&currency=EUR')).toEqual([free, cheap]);
    expect(await ids('&maxPrice=9000&currency=EUR')).toEqual([free, cheap, dear]);
    // Another currency is never converted: under a ceiling in pounds, only the free ones and those in pounds.
    expect(await ids('&maxPrice=100000&currency=GBP')).toEqual([free, pounds]);
    expect(await ids('&maxPrice=0&currency=EUR')).toEqual([free]);

    for (const [query, error] of [
      ['&free=yes', 'InvalidSearchPrice'],
      ['&maxPrice=5000', 'InvalidSearchPrice'],
      ['&maxPrice=-1&currency=EUR', 'InvalidSearchPrice'],
      ['&maxPrice=5000&currency=USD', 'UnknownCurrency'],
    ]) {
      expect(await read(`/experiences?${at}${query}`)).toMatchObject({ status: 400, body: { error } });
    }
  });

  it('answers the checklist to the organiser side before and after each step, and refuses to publish without a price', async () => {
    const organiser = await account();
    const stranger = await account();
    const id = (await command('POST', '/experiences', {}, organiser.token)).result!.id as string;

    const before = await read<Checklist>(`/experiences/${id}/checklist`, organiser.token);
    expect(before.status).toBe(200);
    expect(before.body).toEqual({
      experienceId: id,
      status: 'draft',
      progress: { done: 0, total: 7 },
      steps: [
        { key: 'description', done: false, required: true },
        { key: 'location', done: false, required: true },
        { key: 'access', done: false, required: true },
        { key: 'price', done: false, required: true },
        { key: 'photos', done: false, required: false },
        { key: 'schedule', done: false, required: false },
        { key: 'translations', done: false, required: false },
      ],
      publishBlockers: [
        { code: 'ExperienceDescriptionMissing', message: expect.any(String) },
        { code: 'ExperienceLocationMissing', message: expect.any(String) },
        { code: 'ExperienceAccessMissing', message: expect.any(String) },
        { code: 'ExperiencePriceMissing', message: expect.any(String) },
      ],
    });
    expect((await read(`/experiences/${id}/checklist`, stranger.token)).status).toBe(404);
    expect((await read(`/experiences/${id}/checklist`)).status).toBe(401);

    for (const [method, path, body] of [
      ['PUT', `/experiences/${id}`, description('Balade en kayak')],
      ['PUT', `/experiences/${id}/location`, placeAt(nowhere())],
      ['PUT', `/experiences/${id}/access`, { mode: 'free' }],
    ] as const) {
      expect((await command(method, path, body, organiser.token)).status).toBe('SUCCESS');
    }
    expect(
      (await read<Checklist>(`/experiences/${id}/checklist`, organiser.token)).body.publishBlockers.map(b => b.code),
    ).toEqual(['ExperiencePriceMissing']);
    expect(await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperiencePriceMissing',
    });

    for (const [method, path, body] of [
      ['PUT', `/experiences/${id}/price`, { free: true }],
      ['PUT', `/experiences/${id}/best-times`, { times: [{ from: '07:00', to: '09:00', crowd: 'quiet' }] }],
      ['PUT', `/experiences/${id}/translations/en`, { title: 'Kayak tour', description: 'Two hours' }],
    ] as const) {
      expect((await command(method, path, body, organiser.token)).status).toBe('SUCCESS');
    }
    const after = (await read<Checklist>(`/experiences/${id}/checklist`, organiser.token)).body;
    expect(after.progress).toEqual({ done: 6, total: 7 });
    expect(after.steps.filter(step => !step.done).map(step => step.key)).toEqual(['photos']);
    expect(after.publishBlockers).toEqual([]);
    expect((await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).status).toBe('SUCCESS');
  });

  it('unpublishes an experience: hidden from the search and from others, kept by its organiser, then published again', async () => {
    const organiser = await account();
    const stranger = await account();
    const base = nowhere();
    const id = await publishedAt(organiser.token, placeAt(base), 'Phare des Baleines');
    const found = async () =>
      (await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5`)).body.experiences.map(
        card => card.id,
      );
    expect(await found()).toEqual([id]);

    expect(await command('POST', `/experiences/${id}/unpublish`, undefined, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect((await command('POST', `/experiences/${id}/unpublish`, undefined, organiser.token)).status).toBe('SUCCESS');
    expect(await command('POST', `/experiences/${id}/unpublish`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperienceNotPublished',
    });
    expect(await found()).toEqual([]);
    expect((await read(`/experiences/${id}`)).status).toBe(404);
    expect((await read(`/experiences/${id}`, stranger.token)).status).toBe(404);
    expect((await read(`/experiences/${id}/occurrences`)).status).toBe(404);
    expect(
      (await read<{ status: string; unpublishedAt: string }>(`/experiences/${id}`, organiser.token)).body,
    ).toMatchObject({ status: 'unpublished', unpublishedAt: expect.any(String) });

    expect((await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).status).toBe('SUCCESS');
    expect(await found()).toEqual([id]);
    expect((await read<{ status: string }>(`/experiences/${id}`)).body.status).toBe('published');
  });

  it('archives an experience for good: every change refused, its occurrences included, and hidden from all but its organiser', async () => {
    const organiser = await account();
    const stranger = await account();
    const base = nowhere();
    const id = await publishedAt(organiser.token, placeAt(base), 'Fort Boyard');
    const scheduled = await command(
      'POST',
      `/experiences/${id}/occurrences`,
      { start: `${day(10)}T18:00`, end: `${day(10)}T20:00` },
      organiser.token,
    );
    const [occurrence] = scheduled.result!.ids as string[];

    expect(await command('POST', `/experiences/${id}/archive`, undefined, stranger.token)).toMatchObject({
      status: 'ERROR',
      error: 'NotAnExperienceOrganiser',
    });
    expect((await command('POST', `/experiences/${id}/archive`, undefined, organiser.token)).status).toBe('SUCCESS');

    for (const [method, path, body] of [
      ['POST', `/experiences/${id}/archive`, undefined],
      ['POST', `/experiences/${id}/publish`, undefined],
      ['POST', `/experiences/${id}/unpublish`, undefined],
      ['PUT', `/experiences/${id}`, description('Fort')],
      ['PUT', `/experiences/${id}/translations/en`, { title: 'Fort', description: 'At sea' }],
      ['PUT', `/experiences/${id}/location`, placeAt(base)],
      ['PUT', `/experiences/${id}/access`, { mode: 'free' }],
      ['PUT', `/experiences/${id}/price`, { free: true }],
      ['PUT', `/experiences/${id}/opening-hours`, { week: {} }],
      ['PUT', `/experiences/${id}/best-times`, { times: [] }],
      ['PUT', `/experiences/${id}/photos/order`, { photoIds: [] }],
      ['POST', `/experiences/${id}/photos/from-url`, { url: 'https://photos.example/fort.jpg' }],
      ['POST', `/experiences/${id}/occurrences`, { start: `${day(12)}T18:00`, end: `${day(12)}T20:00` }],
      ['POST', `/occurrences/${occurrence}/cancel`, undefined],
    ] as const) {
      expect(await command(method, path, body, organiser.token)).toMatchObject({
        status: 'ERROR',
        error: 'ExperienceIsArchived',
      });
    }

    expect(
      (await read<Page>(`/experiences?lat=${base.latitude}&lng=${base.longitude}&radiusKm=5`)).body.experiences,
    ).toEqual([]);
    expect((await read(`/experiences/${id}`)).status).toBe(404);
    expect((await read(`/experiences/${id}`, stranger.token)).status).toBe(404);
    expect((await read<{ status: string }>(`/experiences/${id}`, organiser.token)).body.status).toBe('archived');
    // Archiving does not cancel its occurrences in this slice.
    expect(
      (await read<Occurrence[]>(`/experiences/${id}/occurrences`, organiser.token)).body.map(each => each.status),
    ).toEqual(['scheduled']);
    expect((await read<Checklist>(`/experiences/${id}/checklist`, organiser.token)).body.status).toBe('archived');
  });
});
