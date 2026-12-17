import sharp from 'sharp';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The photos of an experience over HTTP (the experience-catalog storm: as a listing's), against a real PostgreSQL: added from the bytes
 * the site sends, from an address, or imported from the files an assistant passes, each normalised (upright, no metadata); read on the
 * experience, on the organiser's own and as the cover of a search's card; put in order and removed, the object gone from the store once
 * the removal's fact is durable; by the organiser side and by nobody else, a stranger refused before anything is fetched; and refused by
 * name when no store is configured. The store is the local stand-in (the bytes in the database, served by the server itself), and the
 * addresses are answered by a fake network behind the real fetcher's guards: no bucket and no Internet in the suite.
 */
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const image = (r: number) => sharp({ create: { width: 32, height: 24, channels: 3, background: { r, g: 90, b: 40 } } });
let JPEG: Uint8Array;
let SIDEWAYS: Uint8Array;
let PNG: Uint8Array;
let WEBP: Uint8Array;

/** The network the from-url and import ways see: a public host with images and a PDF, a private host, nothing else. */
const HOSTS: Record<string, string[]> = { 'img.example': ['93.184.216.34'], 'intranet.example': ['10.0.0.8'] };
const fetched: string[] = [];
const photoNetwork = {
  fetch: (async (input: string | URL | Request) => {
    const url = String(input);
    fetched.push(url);
    const path = new URL(url).pathname;
    if (path === '/view.png') return new Response(Buffer.from(PNG), { status: 200 });
    if (path === '/beach.webp') return new Response(Buffer.from(WEBP), { status: 200 });
    if (path === '/notes.pdf') return new Response(Buffer.from(PDF), { status: 200 });
    if (path === '/missing.jpg') return new Response('', { status: 404 });
    throw new Error(`ENOTFOUND ${url}`);
  }) as typeof fetch,
  resolve: async (hostname: string) => {
    if (!(hostname in HOSTS)) throw new Error('ENOTFOUND');
    return HOSTS[hostname];
  },
};

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  JPEG = new Uint8Array(await image(200).jpeg().toBuffer());
  SIDEWAYS = new Uint8Array(
    await image(120)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({ IFD0: { Make: 'Phone' } })
      .toBuffer(),
  );
  PNG = new Uint8Array(await image(60).png().toBuffer());
  WEBP = new Uint8Array(await image(30).webp().toBuffer());
  app = await createApplication({ photosLocal: true, photoNetwork });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

const request = (method: string, path: string, body?: unknown, token?: string, at = api) =>
  fetch(`${at}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

const read = async <T>(path: string, token?: string): Promise<T> =>
  (await (await request('GET', path, undefined, token)).json()) as T;

async function settled(operationId: string, token?: string, at = api): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${at}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string, at = api): Promise<Settled> {
  const accepted = await request(method, path, body, token, at);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token, at);
}

let accounts = 0;
async function account(at = api): Promise<string> {
  const email = `experience-photos-${++accounts}-${Date.now()}@example.com`;
  const accepted = await request(
    'POST',
    '/accounts',
    { email, password: 'a-long-password', roles: ['host'] },
    undefined,
    at,
  );
  await settled(((await accepted.json()) as { operationId: string }).operationId, undefined, at);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' }, undefined, at);
  return ((await login.json()) as { token: string }).token;
}

/** A point of its own for each search, so that suites never meet. */
const point = () => ({ latitude: -30 - Math.random() * 20, longitude: 100 + Math.random() * 40 });

/** An experience drafted by `token`, described, placed at `where`, given free access and priced free: its id. */
async function experience(token: string, where = point(), at = api): Promise<string> {
  const id = (await command('POST', '/experiences', {}, token, at)).result!.id as string;
  const steps: [string, string, unknown][] = [
    [
      'PUT',
      `/experiences/${id}`,
      { defaultLanguage: 'fr', title: 'Balade', description: 'Le long du port', categories: ['nature'] },
    ],
    [
      'PUT',
      `/experiences/${id}/location`,
      { ...where, address: 'Quai', city: 'La Rochelle', country: 'FR', timeZone: 'Europe/Paris' },
    ],
    ['PUT', `/experiences/${id}/access`, { mode: 'free' }],
    ['PUT', `/experiences/${id}/price`, { free: true }],
  ];
  for (const [method, path, body] of steps)
    expect((await command(method, path, body, token, at)).status).toBe('SUCCESS');
  return id;
}

/** Sends a photo as the file itself, and follows its operation. */
async function add(id: string, name: string, bytes: Uint8Array, token: string, at = api): Promise<Settled> {
  const accepted = await fetch(`${at}/experiences/${id}/photos?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
    body: Buffer.from(bytes),
  });
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token, at);
}

type Photo = { id: string; url: string; type: string; size: number; addedAt: string };
type Card = { id: string; cover: Photo | null };

async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The state expected never came');
}

describe('The photos of an experience (the experience-catalog storm)', () => {
  it('adds them from the bytes, reads them on the experience and on a search card, puts them in order and removes one', async () => {
    const organiser = await account();
    const where = point();
    const id = await experience(organiser, where);
    expect((await command('POST', `/experiences/${id}/publish`, undefined, organiser)).status).toBe('SUCCESS');

    const first = await add(id, 'harbour.jpg', SIDEWAYS, organiser);
    expect(first.status).toBe('SUCCESS');
    const a = first.result as Photo;
    expect(a).toEqual({
      id: expect.any(String),
      url: expect.stringMatching(new RegExp(`^${api}/photos/experiences/${id}/`)),
      type: 'image/jpeg',
      size: expect.any(Number),
      addedAt: expect.any(String),
    });
    // Normalised before it is kept: upright, its metadata gone.
    const served = await fetch(a.url);
    expect([served.status, served.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
    const kept = await sharp(Buffer.from(await served.arrayBuffer())).metadata();
    expect([kept.width, kept.height, kept.orientation, kept.exif]).toEqual([24, 32, undefined, undefined]);

    const b = (await add(id, 'view.png', PNG, organiser)).result as Photo;
    expect(b).toMatchObject({ type: 'image/png', size: PNG.length });
    expect((await read<{ photos: Photo[] }>(`/experiences/${id}`)).photos).toEqual([a, b]);
    const search = `/experiences?lat=${where.latitude}&lng=${where.longitude}&radiusKm=5`;
    expect((await read<{ experiences: Card[] }>(search)).experiences).toEqual([
      expect.objectContaining({ id, cover: a }),
    ]);

    const reordered = await command('PUT', `/experiences/${id}/photos/order`, { photoIds: [b.id, a.id] }, organiser);
    expect(reordered).toMatchObject({ status: 'SUCCESS', result: { photos: [b, a] } });
    expect(await command('PUT', `/experiences/${id}/photos/order`, { photoIds: [b.id] }, organiser)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidPhotoOrder',
    });
    expect((await read<{ photos: Photo[] }>(`/experiences/${id}`)).photos).toEqual([b, a]);
    expect((await read<{ experiences: Card[] }>(search)).experiences[0].cover).toEqual(b);
    const mine = await read<{ id: string; photos: Photo[] }[]>('/my/experiences', organiser);
    expect(mine.find(each => each.id === id)!.photos).toEqual([b, a]);

    const removed = await command('POST', `/experiences/${id}/photos/${b.id}/remove`, undefined, organiser);
    expect(removed).toMatchObject({ status: 'SUCCESS', result: { photos: [a] } });
    await eventually(async () => (await fetch(b.url)).status === 404);
    expect((await fetch(a.url)).status).toBe(200);
    expect(await command('POST', `/experiences/${id}/photos/${b.id}/remove`, undefined, organiser)).toMatchObject({
      status: 'ERROR',
      error: 'PhotoNotFound',
    });
    expect((await read<{ experiences: Card[] }>(search)).experiences[0].cover).toEqual(a);
  });

  it('adds one from an address, and refuses by name an address it may not fetch, one it cannot reach and a file that is no photo', async () => {
    const organiser = await account();
    const id = await experience(organiser);
    const fromUrl = (url: string) => command('POST', `/experiences/${id}/photos/from-url`, { url }, organiser);

    expect(await fromUrl('https://img.example/view.png')).toMatchObject({
      status: 'SUCCESS',
      result: { type: 'image/png', size: PNG.length },
    });
    expect((await fromUrl('http://img.example/view.png')).error).toBe('PhotoUrlNotAllowed');
    expect((await fromUrl('https://intranet.example/view.png')).error).toBe('PhotoUrlNotAllowed');
    expect((await fromUrl('https://img.example/missing.jpg')).error).toBe('PhotoUnreachable');
    expect((await fromUrl('https://img.example/notes.pdf')).error).toBe('UnsupportedPhotoType');
    expect((await add(id, 'notes.jpg', PDF, organiser)).error).toBe('UnsupportedPhotoType');
    expect((await request('POST', `/experiences/${id}/photos/from-url`, {}, organiser)).status).toBe(400);
    expect((await read<{ photos: Photo[] }>(`/experiences/${id}`, organiser)).photos).toHaveLength(1);
  });

  it('imports the files an assistant passes, each answered on its own, and answers a retry alreadyImported', async () => {
    const organiser = await account();
    const id = await experience(organiser);
    const files = [
      { provider: 'chatgpt', fileId: 'file-1', url: 'https://img.example/view.png?sig=secret' },
      { provider: 'chatgpt', fileId: 'file-2', url: 'https://img.example/notes.pdf?sig=secret' },
      { provider: 'chatgpt', fileId: 'file-3', url: 'https://img.example/beach.webp?sig=secret', name: 'beach.webp' },
    ];
    const imported = await command('POST', `/experiences/${id}/photos/import`, { photos: files }, organiser);
    expect(imported.status).toBe('SUCCESS');
    const answer = imported.result as {
      results: { fileId: string; status: string; error?: { code: string } }[];
      summary: Record<string, number>;
      photos: Photo[];
    };
    expect(answer.results.map(each => [each.fileId, each.error?.code ?? each.status])).toEqual([
      ['file-1', 'uploaded'],
      ['file-2', 'UnsupportedPhotoType'],
      ['file-3', 'uploaded'],
    ]);
    expect(answer.summary).toMatchObject({
      requested: 3,
      uploaded: 2,
      rejected: 1,
      totalPhotos: 2,
      remainingSlots: 18,
    });
    expect(JSON.stringify(imported)).not.toContain('sig=secret');

    const again = await command('POST', `/experiences/${id}/photos/import`, { photos: files }, organiser);
    const retried = again.result as typeof answer;
    expect(retried.results.map(each => [each.fileId, each.error?.code ?? each.status])).toEqual([
      ['file-1', 'alreadyImported'],
      ['file-2', 'UnsupportedPhotoType'],
      ['file-3', 'alreadyImported'],
    ]);
    expect((await read<{ photos: Photo[] }>(`/experiences/${id}`, organiser)).photos).toEqual(answer.photos);
    expect(await command('POST', `/experiences/${id}/photos/import`, { photos: [] }, organiser)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidPhotoImport',
    });
  });

  it('refuses a stranger by name before anything is fetched or kept', async () => {
    const organiser = await account();
    const stranger = await account();
    const id = await experience(organiser);
    const a = (await add(id, 'a.jpg', JPEG, organiser)).result as Photo;
    fetched.length = 0;

    const url = 'https://img.example/view.png?stranger';
    expect((await command('POST', `/experiences/${id}/photos/from-url`, { url }, stranger)).error).toBe(
      'NotAnExperienceOrganiser',
    );
    expect(
      (
        await command(
          'POST',
          `/experiences/${id}/photos/import`,
          { photos: [{ provider: 'chatgpt', fileId: 'f', url }] },
          stranger,
        )
      ).error,
    ).toBe('NotAnExperienceOrganiser');
    expect(fetched).toEqual([]);
    expect((await add(id, 'b.jpg', JPEG, stranger)).error).toBe('NotAnExperienceOrganiser');
    expect((await command('PUT', `/experiences/${id}/photos/order`, { photoIds: [a.id] }, stranger)).error).toBe(
      'NotAnExperienceOrganiser',
    );
    expect((await command('POST', `/experiences/${id}/photos/${a.id}/remove`, undefined, stranger)).error).toBe(
      'NotAnExperienceOrganiser',
    );
    expect((await read<{ photos: Photo[] }>(`/experiences/${id}`, organiser)).photos).toEqual([a]);
    const anonymous = await fetch(`${api}/experiences/${id}/photos?name=a.jpg`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.from(JPEG),
    });
    expect(anonymous.status).toBe(401);
  });
});

describe('Without a store (the experience-catalog storm)', () => {
  it('refuses an add by name, PhotosNotConfigured, and never 5xx', async () => {
    const bare = await createApplication();
    await bare.start(0);
    const at = `${bare.address}/${bare.apiPrefix}`;
    try {
      const organiser = await account(at);
      const id = await experience(organiser, point(), at);
      expect(await add(id, 'a.jpg', JPEG, organiser, at)).toMatchObject({
        status: 'ERROR',
        error: 'PhotosNotConfigured',
      });
      const page = (await (
        await fetch(`${at}/experiences/${id}`, { headers: { authorization: `Bearer ${organiser}` } })
      ).json()) as {
        photos: Photo[];
      };
      expect(page.photos).toEqual([]);
    } finally {
      await bare.stop();
    }
  });
});
