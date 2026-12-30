import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A visit's guide shared with the travellers who keep the same card later (ADR 242), as the owner asked it on 30 December 2026: the
 * Fort Vauban guide one trip wrote is offered to another trip that keeps the same card, taken, read and rated there, and kept there
 * when its author removes it.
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
  tripId: string;
  visitId: string;
  title: string;
  steps: { id: string }[];
  shared: boolean;
  taken: boolean;
  mayShare: boolean;
  author: string | null;
  rating: { average: number | null; count: number };
  myStars: number | null;
};
type Offered = {
  guideId: string;
  title: string;
  author: string | null;
  rating: { average: number | null; count: number };
};

async function named(token: string, firstName: string): Promise<void> {
  const passport = await request(
    'PUT',
    '/accounts/me/passport',
    { firstName, lastName: 'Durand', presentation: '', languages: [], city: 'Nantes' },
    token,
  );
  expect(passport.status).toBeLessThan(300);
  if (passport.status === 202) await settled(((await passport.json()) as { operationId: string }).operationId, token);
}

async function tripWithFort(token: string, sourceId: string | null): Promise<{ tripId: string; visitId: string }> {
  const tripId = (await command('POST', '/trips', { name: 'Charente', from: today, to: after(2) }, token)).result!.id;
  const visit = { title: 'Fort Vauban', day: today, place: { name: 'Fouras', lat: 45.98, lng: -1.09 }, sourceId };
  const added = await command('POST', `/trips/${tripId}/visits`, { visits: [visit] }, token);
  return { tripId, visitId: added.result!.ids![0] };
}

describe('Trips: a visit’s guide shared with the travellers who keep the same card (ADR 242)', () => {
  it('is offered to another trip once shared, taken and read there, rated by who took it, and kept when its author removes it', async () => {
    const card = `datatourisme-${Date.now()}`;
    const author = await account(`shared-author-${Date.now()}@example.com`);
    await named(author, 'Camille');
    const first = await tripWithFort(author, card);
    const own = `/trips/${first.tripId}/visits/${first.visitId}/guide`;
    expect((await command('PUT', own, { guide: fortVauban(), expectedVersion: 0 }, author)).status).toBe('SUCCESS');

    const traveller = await account(`shared-traveller-${Date.now()}@example.com`);
    const second = await tripWithFort(traveller, card);
    const offered = `/trips/${second.tripId}/visits/${second.visitId}/shared-guides`;
    const offers = async () => (await (await request('GET', offered, undefined, traveller)).json()) as Offered[];

    // Private until its author shares it; only its author does.
    expect(await offers()).toEqual([]);
    const mine = (await (await request('GET', own, undefined, author)).json()) as Guide;
    expect(mine).toMatchObject({ shared: false, taken: false, mayShare: true, author: null });
    const companion = await account(`shared-companion-${Date.now()}@example.com`);
    expect((await command('POST', `${own}/share`, undefined, companion)).error).toBe('NotATripMember');
    expect((await command('POST', `${own}/share`, undefined, author)).status).toBe('SUCCESS');

    // Offered to the other trip, with its author's first name and no rating yet; never to a visit kept from no card.
    const [fort] = await offers();
    expect(fort).toMatchObject({
      guideId: mine.id,
      title: 'Fort Vauban',
      author: 'Camille D.',
      rating: { average: null, count: 0 },
    });
    const byHand = await tripWithFort(traveller, null);
    expect(
      await (
        await request('GET', `/trips/${byHand.tripId}/visits/${byHand.visitId}/shared-guides`, undefined, traveller)
      ).json(),
    ).toEqual([]);
    expect(
      (
        await command(
          'POST',
          `/trips/${byHand.tripId}/visits/${byHand.visitId}/guide/take`,
          { guideId: fort.guideId },
          traveller,
        )
      ).error,
    ).toBe('VisitWithoutCard');

    // Taken: the visit reads it under its own trip, its author named, and the trip says it has a guide.
    const path = `/trips/${second.tripId}/visits/${second.visitId}/guide`;
    expect((await command('POST', `${path}/take`, { guideId: fort.guideId }, traveller)).status).toBe('SUCCESS');
    const taken = (await (await request('GET', path, undefined, traveller)).json()) as Guide;
    expect(taken).toMatchObject({
      id: mine.id,
      tripId: second.tripId,
      visitId: second.visitId,
      taken: true,
      shared: true,
      mayShare: false,
      author: 'Camille D.',
      myStars: null,
    });
    const trip = (await (await request('GET', `/trips/${second.tripId}`, undefined, traveller)).json()) as {
      visits: { id: string; sourceId?: string | null; guide: { guideId: string } | null }[];
    };
    expect(trip.visits.find(v => v.id === second.visitId)?.guide?.guideId).toBe(mine.id);
    expect(trip.visits.find(v => v.id === second.visitId)?.sourceId).toBe(card);
    expect(await offers()).toEqual([]);
    // Walked as its own: the traveller's progress, on the author's steps.
    expect((await command('POST', `${path}/start`, {}, traveller)).status).toBe('SUCCESS');
    // A visit that follows one is not written its own until it leaves it.
    expect((await command('PUT', path, { guide: fortVauban(), expectedVersion: 0 }, traveller)).error).toBe(
      'VisitHasGuide',
    );

    // Rated by who took it, from 1 to 5, changed at will; the author's own trip cannot.
    expect((await command('POST', `${path}/rate`, { stars: 6 }, traveller)).error).toBe('InvalidGuideRating');
    expect((await command('POST', `${path}/rate`, { stars: 3 }, traveller)).status).toBe('SUCCESS');
    expect((await command('POST', `${path}/rate`, { stars: 4 }, traveller)).status).toBe('SUCCESS');
    expect((await command('POST', `${own}/rate`, { stars: 5 }, author)).error).toBe('NoSharedGuide');
    const rated = (await (await request('GET', path, undefined, traveller)).json()) as Guide;
    expect(rated).toMatchObject({ myStars: 4, rating: { average: 4, count: 1 } });

    // Its author removes it: it leaves their visit, and stays for the traveller who took it.
    expect((await command('DELETE', own, undefined, author)).status).toBe('SUCCESS');
    expect((await request('GET', own, undefined, author)).status).toBe(404);
    expect(((await (await request('GET', path, undefined, traveller)).json()) as Guide).title).toBe('Fort Vauban');
    // Their visit can be written a guide again.
    expect((await command('PUT', own, { guide: fortVauban(), expectedVersion: 0 }, author)).status).toBe('SUCCESS');

    // Left, the visit has no guide.
    expect((await command('POST', `${path}/leave`, undefined, traveller)).status).toBe('SUCCESS');
    expect((await request('GET', path, undefined, traveller)).status).toBe(404);
    expect((await command('POST', `${path}/leave`, undefined, traveller)).error).toBe('NoSharedGuide');
  });
});
