import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The guide of an entry of an agenda over HTTP (ADR 243), as the owner asked: « Je veux pouvoir faire des guide peux importe ». Its owner
 * writes it, reads it and follows it, the agenda says it has one, nobody else reads it; attached to a trip it follows the entry and the
 * trip's members read it, progress and all; detached it comes back; removing the entry removes it.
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
  tripId: string | null;
  visitId: string;
  version: number;
  steps: { id: string }[];
  progress: { completedSteps: number };
};
type Agenda = {
  items: { id: string; origin: string; guide: { guideId: string; steps: number; completedSteps: number } | null }[];
};

const agendaOf = async (token: string): Promise<Agenda> =>
  (await (await request('GET', `/agenda?from=${today}`, undefined, token)).json()) as Agenda;

async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('It never happened');
}

describe('Trips: the guide of an agenda entry (ADR 243)', () => {
  it('is written, read and followed by its owner alone, follows the entry into a trip and back, and goes with the entry', async () => {
    const ana = await account(`entry-guide-${Date.now()}@example.com`);
    const bob = await account(`entry-guide-other-${Date.now()}@example.com`);
    const entry = (await command('POST', '/agenda/entries', { title: 'Fort Vauban', day: after(2) }, ana)).result!.id;

    expect((await request('GET', `/agenda/entries/${entry}/guide`, undefined, ana)).status).toBe(404);
    const saved = await command(
      'PUT',
      `/agenda/entries/${entry}/guide`,
      { guide: fortVauban(), expectedVersion: 0 },
      ana,
    );
    expect(saved).toMatchObject({ status: 'SUCCESS', result: { version: 1 } });
    // Saved twice, it is one save.
    expect(await command('PUT', `/agenda/entries/${entry}/guide`, { guide: fortVauban() }, ana)).toMatchObject({
      status: 'SUCCESS',
      result: { version: 1 },
    });
    const read = (await (await request('GET', `/agenda/entries/${entry}/guide`, undefined, ana)).json()) as Guide;
    expect(read).toMatchObject({ tripId: null, visitId: entry, version: 1 });
    expect(read.steps).toHaveLength(6);
    expect((await agendaOf(ana)).items.find(i => i.id === entry)?.guide).toMatchObject({ steps: 6, completedSteps: 0 });

    // Nobody else reads, writes or removes it.
    expect((await request('GET', `/agenda/entries/${entry}/guide`, undefined, bob)).status).toBe(404);
    expect((await command('PUT', `/agenda/entries/${entry}/guide`, { guide: fortVauban() }, bob)).status).toBe('ERROR');
    expect((await command('DELETE', `/agenda/entries/${entry}/guide`, undefined, bob)).status).toBe('ERROR');

    // Its owner follows it.
    expect(
      (await command('POST', `/agenda/entries/${entry}/guide/complete-step`, { stepId: read.steps[0].id }, ana)).status,
    ).toBe('SUCCESS');
    expect((await agendaOf(ana)).items.find(i => i.id === entry)?.guide).toMatchObject({ completedSteps: 1 });

    // Attached to a trip, it follows the entry: the trip's members read it, and Ana's progress came with it.
    const tripId = (
      await command(
        'POST',
        '/trips',
        { name: 'Charente', stages: [{ place: { name: 'Fouras' }, checkIn: after(1), checkOut: after(4) }] },
        ana,
      )
    ).result!.id;
    const invitation = (
      (await (await request('GET', `/trips/${tripId}`, undefined, ana)).json()) as { invitation: string }
    ).invitation;
    expect((await request('POST', `/trip-invitations/${invitation}/join`, undefined, bob)).status).toBe(200);
    expect((await command('POST', `/agenda/entries/${entry}/attach`, { tripId }, ana)).status).toBe('SUCCESS');
    await eventually(
      async () => (await request('GET', `/trips/${tripId}/visits/${entry}/guide`, undefined, bob)).status === 200,
    );
    const inTrip = (await (
      await request('GET', `/trips/${tripId}/visits/${entry}/guide`, undefined, ana)
    ).json()) as Guide;
    expect(inTrip).toMatchObject({ id: read.id, tripId, progress: { completedSteps: 1 } });
    expect((await request('GET', `/agenda/entries/${entry}/guide`, undefined, ana)).status).toBe(404);

    // Detached by Ana, it comes back to her agenda.
    expect((await command('POST', `/trips/${tripId}/visits/${entry}/detach`, undefined, ana)).status).toBe('SUCCESS');
    await eventually(
      async () => (await request('GET', `/agenda/entries/${entry}/guide`, undefined, ana)).status === 200,
    );
    expect((await request('GET', `/trips/${tripId}/visits/${entry}/guide`, undefined, bob)).status).toBe(404);
    expect((await agendaOf(ana)).items.find(i => i.id === entry)?.guide).toMatchObject({ completedSteps: 1 });

    // Attached again and the trip deleted, it comes back with the entry.
    expect((await command('POST', `/agenda/entries/${entry}/attach`, { tripId }, ana)).status).toBe('SUCCESS');
    await eventually(
      async () => (await request('GET', `/trips/${tripId}/visits/${entry}/guide`, undefined, ana)).status === 200,
    );
    expect((await command('DELETE', `/trips/${tripId}`, undefined, ana)).status).toBe('SUCCESS');
    await eventually(
      async () => (await request('GET', `/agenda/entries/${entry}/guide`, undefined, ana)).status === 200,
    );

    // The entry removed, its guide goes with it.
    expect((await command('DELETE', `/agenda/entries/${entry}`, undefined, ana)).status).toBe('SUCCESS');
    const other = (await command('POST', '/agenda/entries', { title: 'Autre', day: after(2) }, ana)).result!.id;
    expect((await command('PUT', `/agenda/entries/${other}/guide`, { guide: fortVauban() }, ana)).status).toBe(
      'SUCCESS',
    );
    expect((await command('DELETE', `/agenda/entries/${other}/guide`, undefined, ana)).status).toBe('SUCCESS');
    expect((await request('GET', `/agenda/entries/${other}/guide`, undefined, ana)).status).toBe(404);
  });
});
