import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A visit's guide over HTTP (ADR 238), from the Fort Vauban incident: an assistant wrote a guide of six steps, with sources, longer
 * than a visit's note may be, and saving it in the note was refused. Here the guide is saved whole on its own, read back step by step
 * with its sources, the note left as it was; the trip says only that there is a guide; saved twice it is one save; a writer on a
 * stale version is refused; removing the visit removes its guide.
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

type Settled = { status: string; error?: string; result?: { id: string; ids?: string[]; version?: number } };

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

const LONG = 'Ce que dit la page ouverte, vérifié dans une seconde source quand c’est l’essentiel. ';
const STEPS = [
  'L’esplanade',
  'Le donjon médiéval',
  'Les remparts',
  'La batterie maritime',
  'Le musée régional',
  'La terrasse et le sémaphore',
];
const fortVauban = (over: Record<string, unknown> = {}) => ({
  language: 'fr',
  title: 'Fort Vauban',
  introduction: 'Un fort au bord de l’estuaire de la Charente.',
  minutes: 60,
  steps: STEPS.map((title, i) => ({
    title,
    history: LONG.repeat(6),
    whatToSee: ['Ce qu’il faut regarder'],
    whatToKnow: ['Ce qu’il faut savoir'],
    narration: `Vous êtes à l’étape ${i + 1}. ${LONG}`,
    minutes: 10,
    photo: i
      ? null
      : {
          url: 'https://upload.wikimedia.org/wikipedia/commons/f/f0/Fort_Vauban_Fouras.jpg',
          credit: 'Auteur, CC BY-SA 4.0',
          page: 'https://commons.wikimedia.org/wiki/File:Fort_Vauban_Fouras.jpg',
        },
    sourceIds: i % 2 ? ['s1', 's2'] : ['s1'],
  })),
  sources: [
    {
      id: 's1',
      title: 'Le fort Vauban',
      publisher: 'Ville de Fouras',
      url: 'https://example.org/fort-vauban',
      type: 'monument',
    },
    {
      id: 's2',
      title: 'Fouras',
      publisher: 'Wikipédia',
      url: 'https://fr.wikipedia.org/wiki/Fouras',
      type: 'encyclopedia',
    },
  ],
  ...over,
});

type Guide = {
  id: string;
  version: number;
  steps: { id: string; title: string; sourceIds: string[]; photo: unknown }[];
  place: unknown;
  sources: unknown[];
};
type TripRead = { visits: { id: string; note: string | null; guide: unknown }[] };

async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('It never happened');
}

describe('Trips: the guide of a visit (the Fort Vauban incident)', () => {
  it('is saved whole beside its visit, read step by step with its sources, the note untouched; saved twice it is one save', async () => {
    const owner = await account(`guide-owner-${Date.now()}@example.com`);
    const tripId = (await command('POST', '/trips', { name: 'Charente', from: today, to: after(2) }, owner)).result!.id;
    const added = await command(
      'POST',
      `/trips/${tripId}/visits`,
      {
        visits: [
          {
            title: 'Fort Vauban',
            day: today,
            time: '10:00',
            note: 'Parking derrière le fort.',
            place: { name: 'Fouras', lat: 45.98, lng: -1.09 },
          },
        ],
      },
      owner,
    );
    const visitId = added.result!.ids![0];
    const path = `/trips/${tripId}/visits/${visitId}/guide`;

    expect((await request('GET', path, undefined, owner)).status).toBe(404);
    expect(JSON.stringify(fortVauban()).length).toBeGreaterThan(2000);
    const saved = await command('PUT', path, { guide: fortVauban(), expectedVersion: 0 }, owner);
    expect(saved).toMatchObject({ status: 'SUCCESS', result: { version: 1 } });

    const guide = (await (await request('GET', path, undefined, owner)).json()) as Guide;
    expect(guide.version).toBe(1);
    expect(guide.steps.map(s => s.title)).toEqual(STEPS);
    expect(guide.steps[1].sourceIds).toEqual(['s1', 's2']);
    expect(guide.steps[0].photo).toEqual({
      url: 'https://upload.wikimedia.org/wikipedia/commons/f/f0/Fort_Vauban_Fouras.jpg',
      credit: 'Auteur, CC BY-SA 4.0',
      page: 'https://commons.wikimedia.org/wiki/File:Fort_Vauban_Fouras.jpg',
    });
    expect(guide.steps[1].photo).toBeNull();
    // The visit's place beside it: where a step with no point of its own is shown on a map.
    expect(guide.place).toEqual({ name: 'Fouras', lat: 45.98, lng: -1.09 });
    expect(guide.sources).toHaveLength(2);

    const trip = (await (await request('GET', `/trips/${tripId}`, undefined, owner)).json()) as TripRead;
    expect(trip.visits[0].note).toBe('Parking derrière le fort.');
    expect(trip.visits[0].guide).toEqual({
      guideId: guide.id,
      language: 'fr',
      title: 'Fort Vauban',
      steps: 6,
      minutes: 60,
      version: 1,
      completedSteps: 0,
    });
    const now = (await (await request('GET', `/trips/${tripId}/now`, undefined, owner)).json()) as TripRead;
    expect(now.visits[0].guide).toMatchObject({ steps: 6 });

    // Sent again, the same guide saves nothing: still version 1.
    expect(await command('PUT', path, { guide: fortVauban(), expectedVersion: 0 }, owner)).toMatchObject({
      status: 'SUCCESS',
      result: { version: 1 },
    });
    // A writer on a stale version is refused; on the version read, it revises, the steps it keeps keeping their ids.
    const revised = fortVauban({ title: 'Le fort Vauban de Fouras' });
    expect(await command('PUT', path, { guide: revised, expectedVersion: 0 }, owner)).toMatchObject({
      status: 'ERROR',
      error: 'GuideChanged',
    });
    expect(await command('PUT', path, { guide: revised, expectedVersion: 1 }, owner)).toMatchObject({
      status: 'SUCCESS',
      result: { version: 2 },
    });
    const again = (await (await request('GET', path, undefined, owner)).json()) as Guide;
    expect(again.steps.map(s => s.id)).toEqual(guide.steps.map(s => s.id));
  });

  it('is refused for what it says by name, for its shape by the transport, and to anyone outside the trip', async () => {
    const owner = await account(`guide-rules-${Date.now()}@example.com`);
    const stranger = await account(`guide-outsider-${Date.now()}@example.com`);
    const tripId = (await command('POST', '/trips', { name: 'Oléron', from: today, to: after(1) }, owner)).result!.id;
    const visitId = (
      await command('POST', `/trips/${tripId}/visits`, { visits: [{ title: 'Phare', day: today }] }, owner)
    ).result!.ids![0];
    const path = `/trips/${tripId}/visits/${visitId}/guide`;

    expect(
      await command(
        'PUT',
        path,
        { guide: fortVauban({ steps: [{ title: 'A', history: 'B', sourceIds: ['s9'] }] }) },
        owner,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidGuide' });
    expect((await request('PUT', path, { expectedVersion: 0 }, owner)).status).toBe(400);
    expect(await command('PUT', path, { guide: fortVauban() }, stranger)).toMatchObject({
      status: 'ERROR',
      error: 'NotATripMember',
    });
    expect(await command('PUT', `/trips/${tripId}/visits/nope/guide`, { guide: fortVauban() }, owner)).toMatchObject({
      status: 'ERROR',
      error: 'NotFound',
    });
    await command('PUT', path, { guide: fortVauban() }, owner);
    expect((await request('GET', path, undefined, stranger)).status).toBe(403);
    expect((await request('PUT', path, { guide: fortVauban() })).status).toBe(401);
  });

  it('is removed on its own, the visit staying, and goes with its visit', async () => {
    const owner = await account(`guide-remove-${Date.now()}@example.com`);
    const tripId = (await command('POST', '/trips', { name: 'Ré', from: today, to: after(1) }, owner)).result!.id;
    const ids = (
      await command(
        'POST',
        `/trips/${tripId}/visits`,
        {
          visits: [
            { title: 'Fort', day: today },
            { title: 'Phare', day: today },
          ],
        },
        owner,
      )
    ).result!.ids!;
    const pathOf = (id: string) => `/trips/${tripId}/visits/${id}/guide`;
    for (const id of ids)
      expect((await command('PUT', pathOf(id), { guide: fortVauban() }, owner)).status).toBe('SUCCESS');

    expect((await command('DELETE', pathOf(ids[0]), undefined, owner)).status).toBe('SUCCESS');
    expect((await request('GET', pathOf(ids[0]), undefined, owner)).status).toBe(404);
    expect(await command('DELETE', pathOf(ids[0]), undefined, owner)).toMatchObject({
      status: 'ERROR',
      error: 'NotFound',
    });
    const trip = (await (await request('GET', `/trips/${tripId}`, undefined, owner)).json()) as TripRead;
    expect(trip.visits.map(v => v.guide === null)).toEqual([true, false]);

    expect((await command('DELETE', `/trips/${tripId}/visits/${ids[1]}`, undefined, owner)).status).toBe('SUCCESS');
    await eventually(async () => (await request('GET', pathOf(ids[1]), undefined, owner)).status === 404);
  });

  it('keeps each traveller’s own place in the walk, through a revision, and forgets it with the guide (ADR 239)', async () => {
    const ana = await account(`guide-ana-${Date.now()}@example.com`);
    const bob = await account(`guide-bob-${Date.now()}@example.com`);
    const stranger = await account(`guide-walker-${Date.now()}@example.com`);
    const tripId = (await command('POST', '/trips', { name: 'Fouras', from: today, to: after(1) }, ana)).result!.id;
    const invitation = (
      (await (await request('GET', `/trips/${tripId}`, undefined, ana)).json()) as { invitation: string }
    ).invitation;
    expect((await request('POST', `/trip-invitations/${invitation}/join`, undefined, bob)).status).toBe(200);
    const visitId = (
      await command('POST', `/trips/${tripId}/visits`, { visits: [{ title: 'Fort Vauban', day: today }] }, ana)
    ).result!.ids![0];
    const path = `/trips/${tripId}/visits/${visitId}/guide`;
    expect((await command('PUT', path, { guide: fortVauban() }, ana)).status).toBe('SUCCESS');
    const read = async (token: string) =>
      (await (await request('GET', path, undefined, token)).json()) as Guide & {
        progress: { currentStepId: string | null; completedStepIds: string[]; completedSteps: number };
      };
    const ids = (await read(ana)).steps.map(s => s.id);
    expect((await read(ana)).progress).toEqual({
      currentStepId: null,
      completedStepIds: [],
      completedSteps: 0,
      startedAt: null,
      completedAt: null,
    });

    expect(await command('POST', `${path}/start`, {}, ana)).toMatchObject({ status: 'SUCCESS' });
    expect((await read(ana)).progress.currentStepId).toBe(ids[0]);
    expect((await command('POST', `${path}/complete-step`, { stepId: ids[0] }, ana)).status).toBe('SUCCESS');
    expect((await command('POST', `${path}/complete-step`, { stepId: ids[1] }, ana)).status).toBe('SUCCESS');
    expect((await read(ana)).progress).toMatchObject({ currentStepId: ids[2], completedSteps: 2 });
    // Bob's progress is his: Ana's did not move it.
    expect((await read(bob)).progress.completedSteps).toBe(0);
    const trip = (await (await request('GET', `/trips/${tripId}`, undefined, ana)).json()) as TripRead;
    expect(trip.visits[0].guide).toMatchObject({ steps: 6, completedSteps: 2 });

    expect(await command('POST', `${path}/complete-step`, { stepId: 'nope' }, ana)).toMatchObject({
      status: 'ERROR',
      error: 'UnknownGuideStep',
    });
    expect((await request('POST', `${path}/complete-step`, {}, ana)).status).toBe(400);
    expect(await command('POST', `${path}/start`, {}, stranger)).toMatchObject({
      status: 'ERROR',
      error: 'NotATripMember',
    });

    // A revision keeps the steps' ids, and so their place.
    const revised = fortVauban({ title: 'Le fort Vauban de Fouras' });
    expect((await command('PUT', path, { guide: revised, expectedVersion: 1 }, ana)).status).toBe('SUCCESS');
    expect((await read(ana)).progress).toMatchObject({ currentStepId: ids[2], completedSteps: 2 });

    expect((await command('POST', `${path}/reset`, undefined, ana)).status).toBe('SUCCESS');
    expect((await read(ana)).progress.completedSteps).toBe(0);
    expect((await command('POST', `${path}/complete-step`, { stepId: ids[0] }, bob)).status).toBe('SUCCESS');

    expect((await command('DELETE', path, undefined, ana)).status).toBe('SUCCESS');
    expect(await command('POST', `${path}/start`, {}, bob)).toMatchObject({ status: 'ERROR', error: 'NotFound' });
    expect((await command('PUT', path, { guide: fortVauban() }, ana)).status).toBe('SUCCESS');
    await eventually(async () => (await read(bob)).progress.completedSteps === 0);
  });
});
