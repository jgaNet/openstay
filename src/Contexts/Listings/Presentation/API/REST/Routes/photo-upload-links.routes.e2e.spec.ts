import sharp from 'sharp';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * An upload link (ADR 130): the host opens it for a listing and is answered the page at once; whoever holds it reads the link and
 * adds photos without signing in, until it is closed, replaced or expired; nothing else is done through it.
 */
/** A real image, with a phone's GPS position: a photo sent through the link is written again with no metadata (ADR 157). */
let JPEG: Uint8Array<ArrayBuffer>;
beforeAll(async () => {
  JPEG = new Uint8Array(
    await sharp({ create: { width: 24, height: 16, channels: 3, background: { r: 30, g: 140, b: 120 } } })
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 51/1 24/1' } })
      .toBuffer(),
  );
});
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ photosLocal: true });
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

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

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

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

const DESCRIPTION = {
  title: 'A place by the river',
  city: 'Linkville',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

const secretOf = (url: string) => url.slice(url.indexOf('#') + 1);

async function open(listingId: string, token?: string): Promise<{ status: number; body: Record<string, string> }> {
  const response = await request('POST', `/listings/${listingId}/photo-upload-link/open`, undefined, token);
  return { status: response.status, body: (await response.json()) as Record<string, string> };
}

/** A photo sent through the link, without signing in, followed to its outcome. */
async function send(secret: string, name: string, bytes: Uint8Array): Promise<Settled> {
  const accepted = await fetch(`${api}/photo-upload-links/${secret}/photos?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: Buffer.from(bytes),
  });
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId);
}

const readLink = async (secret: string) => {
  const response = await request('GET', `/photo-upload-links/${secret}`);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

let host: Person;
let listingId: string;
beforeAll(async () => {
  host = await account(`upload-link-${Date.now()}@example.com`, ['host']);
  listingId = (await command('POST', '/listings', DESCRIPTION, host.token)).result!.id as string;
});

describe('an upload link (ADR 130)', () => {
  it('is opened by the host, answered at once, and takes photos from whoever holds it without signing in', async () => {
    const opened = await open(listingId, host.token);
    expect(opened.status).toBe(200);
    expect(opened.body.url).toMatch(/\/photos\/#[0-9a-f]{40}$/);
    expect(Date.parse(opened.body.expiresAt) - Date.now()).toBeGreaterThan(29 * 60_000);
    const secret = secretOf(opened.body.url);

    expect(await readLink(secret)).toEqual({
      status: 200,
      body: {
        title: 'A place by the river',
        status: 'open',
        photos: 0,
        maxPhotos: 20,
        expiresAt: opened.body.expiresAt,
      },
    });

    const added = await send(secret, 'river.jpg', JPEG);
    expect(added).toMatchObject({ status: 'SUCCESS', result: { type: 'image/jpeg', size: expect.any(Number) } });
    const served = Buffer.from(await (await fetch((added.result as { url: string }).url)).arrayBuffer());
    expect((await sharp(served).metadata()).exif).toBeUndefined();
    const refused = await send(secret, 'notes.pdf', PDF);
    expect(refused).toMatchObject({ status: 'ERROR', error: 'UnsupportedPhotoType' });

    const read = (await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as {
      photos: unknown[];
    };
    expect(read.photos).toHaveLength(1);
    expect((await readLink(secret)).body).toMatchObject({ status: 'open', photos: 1 });
  });

  it('is closed by a newer one and on the host’s word, and refuses a link nobody opened', async () => {
    const first = secretOf((await open(listingId, host.token)).body.url);
    const second = secretOf((await open(listingId, host.token)).body.url);
    expect((await send(first, 'a.jpg', JPEG)).error).toBe('PhotoUploadLinkClosed');
    expect((await readLink(first)).body).toMatchObject({ status: 'closed', expiresAt: null });

    expect(
      (await command('POST', `/listings/${listingId}/photo-upload-link/close`, undefined, host.token)).status,
    ).toBe('SUCCESS');
    expect((await send(second, 'b.jpg', JPEG)).error).toBe('PhotoUploadLinkClosed');

    const nobody = 'c'.repeat(40);
    expect((await send(nobody, 'c.jpg', JPEG)).error).toBe('PhotoUploadLinkNotFound');
    expect(await readLink(nobody)).toMatchObject({ status: 404, body: { error: 'PhotoUploadLinkNotFound' } });
  });

  it('is opened by the host only: no caller is a 401, another account is refused', async () => {
    expect((await open(listingId)).status).toBe(401);
    const other = await account(`upload-link-other-${Date.now()}@example.com`, ['host']);
    const refused = await open(listingId, other.token);
    expect(refused.status).toBeGreaterThanOrEqual(403);
    expect(refused.status).toBeLessThan(500);
  });
});
