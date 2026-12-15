import sharp from 'sharp';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The photos of a listing over HTTP (feature listing-photos, ADR 108): added from the bytes the site sends or from an address the
 * assistant gives, read from their bytes, twenty at most, put in order and removed, by the host or a manager of its organisation and
 * by nobody else, never on an archived listing; carried by the listing's read model, the host's listings and the search; the object
 * gone from the store once a removal's fact is durable; and refused by name when no store is configured. The store is the local stand-in
 * (the bytes in the database, served by the server itself), and the addresses are answered by a fake network — a `fetch` and a
 * resolver given to the composition root — behind the real fetcher's guards: no bucket and no Internet in the suite. Every photo is
 * a real image, since every photo is decoded and written again with no metadata before it is kept (ADR 157): the JPEG carries the
 * GPS position a phone writes, and what is served carries none.
 */
let JPEG: Uint8Array<ArrayBuffer>;
let PNG: Uint8Array<ArrayBuffer>;
let WEBP: Uint8Array<ArrayBuffer>;
const canvas = () => sharp({ create: { width: 24, height: 16, channels: 3, background: { r: 30, g: 140, b: 120 } } });
beforeAll(async () => {
  JPEG = new Uint8Array(
    await canvas()
      .jpeg()
      .withExif({
        IFD0: { Make: 'Phone' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '48/1 51/1 24/1',
          GPSLongitudeRef: 'E',
          GPSLongitude: '2/1 21/1 3/1',
        },
      })
      .toBuffer(),
  );
  PNG = new Uint8Array(await canvas().png().toBuffer());
  WEBP = new Uint8Array(await canvas().webp().toBuffer());
});
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const HEIC = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
const MAX_BYTES = 10_485_760;

/** The network the from-url way sees: two public hosts with images, one host that is private, nothing else. */
const HOSTS: Record<string, string[]> = {
  'img.example': ['93.184.216.34'],
  'cdn.example': ['93.184.216.35'],
  'intranet.example': ['10.0.0.8'],
};
const ADDRESSES: Record<string, () => Response> = {
  'https://img.example/photos/kitchen.png': () => new Response(PNG, { status: 200 }),
  'https://img.example/photos/moved.jpg': () =>
    new Response('', { status: 302, headers: { location: 'https://cdn.example/real/kitchen.jpg' } }),
  'https://cdn.example/real/kitchen.jpg': () => new Response(JPEG, { status: 200 }),
  'https://img.example/photos/inside.jpg': () =>
    new Response('', { status: 302, headers: { location: 'https://intranet.example/secret.jpg' } }),
  'https://img.example/photos/notes.pdf': () => new Response(PDF, { status: 200 }),
  'https://img.example/photos/missing.jpg': () => new Response('', { status: 404 }),
};
const photoNetwork = {
  fetch: (async (input: string | URL | Request) => {
    const answer = ADDRESSES[String(input)];
    if (!answer) throw new Error(`ENOTFOUND ${String(input)}`);
    return answer();
  }) as typeof fetch,
  resolve: async (hostname: string) => {
    if (!(hostname in HOSTS)) throw new Error('ENOTFOUND');
    return HOSTS[hostname];
  },
};

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ photosLocal: true, photoNetwork });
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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[], at = api): Promise<Person> {
  const post = (path: string, body: unknown, token?: string) =>
    fetch(`${at}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  const accepted = await post('/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId, undefined, at);
  const login = await post('/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await fetch(`${at}/accounts/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as {
    id: string;
  };
  return { token, id: me.id };
}

const DESCRIPTION = {
  title: 'A place by the river',
  city: 'Photoville',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

async function listing(host: Person, city = DESCRIPTION.city): Promise<string> {
  return (await command('POST', '/listings', { ...DESCRIPTION, city }, host.token)).result!.id as string;
}

type PhotoRead = { id: string; url: string; type: string; size: number; addedAt: string };
type ListingRead = { id: string; organisationId: string | null; photos: PhotoRead[] };

/** Sends a photo as the file itself, and answers the raw response: a 202 whose operation carries the photo, or a refusal. */
const addRaw = (listingId: string, name: string, bytes: Uint8Array, token?: string, at = api) =>
  fetch(`${at}/listings/${listingId}/photos?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: Buffer.from(bytes),
  });

/** Sends a photo and follows its operation. */
async function add(listingId: string, name: string, bytes: Uint8Array, token: string): Promise<Settled> {
  const accepted = await addRaw(listingId, name, bytes, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

const fromUrl = (listingId: string, url: string, token: string) =>
  command('POST', `/listings/${listingId}/photos/from-url`, { url }, token);
const reorder = (listingId: string, photoIds: unknown, token: string) =>
  command('PUT', `/listings/${listingId}/photos/order`, { photoIds }, token);
const remove = (listingId: string, photoId: string, token: string) =>
  command('POST', `/listings/${listingId}/photos/${photoId}/remove`, undefined, token);

async function read(listingId: string, token?: string): Promise<ListingRead> {
  return (await (await request('GET', `/listings/${listingId}`, undefined, token)).json()) as ListingRead;
}

async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The state expected never came');
}

const PHOTO = { id: expect.any(String), url: expect.any(String), addedAt: expect.any(String) };

describe('POST /listings/{id}/photos (feature listing-photos)', () => {
  it('keeps a photo under a public address, read from its bytes whatever its name, and shows it on the listing in order', async () => {
    const host = await account('lp-host-1@example.com', ['host']);
    const listingId = await listing(host);
    expect((await read(listingId, host.token)).photos).toEqual([]);

    const added = await add(listingId, 'room.jpg', JPEG, host.token);
    expect(added.status).toBe('SUCCESS');
    expect(added.result).toEqual({ ...PHOTO, type: 'image/jpeg', size: expect.any(Number) });
    const first = added.result as PhotoRead;
    expect(first.url).toBe(`${api}/photos/listings/${listingId}/${first.url.split('/').pop()}`);
    // The address serves the bytes kept, with their type, to anyone: the image written again, its GPS position gone (ADR 157).
    const served = await fetch(first.url);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    const kept = Buffer.from(await served.arrayBuffer());
    expect(kept.length).toBe(first.size);
    expect(Boolean((await sharp(Buffer.from(JPEG)).metadata()).exif)).toBe(true);
    const metadata = await sharp(kept).metadata();
    expect([metadata.format, metadata.width, metadata.height, metadata.exif]).toEqual(['jpeg', 24, 16, undefined]);

    const png = (await add(listingId, 'scan.pdf', PNG, host.token)).result as PhotoRead;
    expect(png).toMatchObject({ type: 'image/png', size: expect.any(Number) });
    const webp = (await add(listingId, 'view.webp', WEBP, host.token)).result as PhotoRead;
    expect(webp.type).toBe('image/webp');

    expect((await read(listingId, host.token)).photos).toEqual([first, png, webp]);
  });

  it('refuses a HEIC, a PDF, an empty file and a blank name by their rule, a body past 10 MB at once (413), and the twenty-first', async () => {
    const host = await account('lp-host-2@example.com', ['host']);
    const listingId = await listing(host);

    expect(await add(listingId, 'photo.heic', HEIC, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'UnsupportedPhotoType',
    });
    expect(await add(listingId, 'photo.jpg', PDF, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'UnsupportedPhotoType',
    });
    expect(await add(listingId, 'photo.jpg', new Uint8Array(0), host.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidPhotoSize',
    });
    expect(await add(listingId, '', JPEG, host.token)).toMatchObject({ status: 'ERROR', error: 'InvalidPhotoName' });
    expect((await addRaw(listingId, 'photo.jpg', JPEG)).status).toBe(401);
    expect(
      (
        await fetch(`${api}/listings/${listingId}/photos`, {
          method: 'POST',
          headers: { authorization: `Bearer ${host.token}` },
        })
      ).status,
    ).toBe(400);

    const huge = new Uint8Array(MAX_BYTES + 1);
    huge.set(JPEG);
    expect((await addRaw(listingId, 'huge.jpg', huge, host.token)).status).toBe(413);
    expect((await read(listingId, host.token)).photos).toEqual([]);

    for (let n = 1; n <= 20; n++) expect((await add(listingId, `p${n}.jpg`, JPEG, host.token)).status).toBe('SUCCESS');
    expect(await add(listingId, 'p21.jpg', JPEG, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'TooManyPhotos',
    });
    expect((await read(listingId, host.token)).photos).toHaveLength(20);
  });
});

describe('POST /listings/{id}/photos/from-url (feature listing-photos)', () => {
  it('fetches what a public https address holds, following a redirect to a public host, and adds it as the site’s bytes', async () => {
    const host = await account('lp-host-3@example.com', ['host']);
    const listingId = await listing(host);

    const added = await fromUrl(listingId, 'https://img.example/photos/kitchen.png', host.token);
    expect(added.status).toBe('SUCCESS');
    expect(added.result).toEqual({ ...PHOTO, type: 'image/png', size: expect.any(Number) });
    expect((added.result as PhotoRead).url).toMatch(new RegExp(`^${api}/photos/listings/${listingId}/`));

    const moved = await fromUrl(listingId, 'https://img.example/photos/moved.jpg', host.token);
    expect(moved.result).toMatchObject({ type: 'image/jpeg', size: expect.any(Number) });
    expect((await read(listingId, host.token)).photos.map(each => each.type)).toEqual(['image/png', 'image/jpeg']);
  });

  it('refuses by name an address it may not fetch, one it cannot reach, and one that holds no photo', async () => {
    const host = await account('lp-host-4@example.com', ['host']);
    const listingId = await listing(host);

    for (const url of [
      'http://img.example/photos/kitchen.png',
      'https://intranet.example/secret.jpg',
      'https://127.0.0.1/secret.jpg',
      'https://169.254.169.254/latest/meta-data',
      'https://img.example/photos/inside.jpg',
    ]) {
      expect([url, (await fromUrl(listingId, url, host.token)).error]).toEqual([url, 'PhotoUrlNotAllowed']);
    }
    expect(await fromUrl(listingId, 'https://img.example/photos/missing.jpg', host.token)).toMatchObject({
      error: 'PhotoUnreachable',
    });
    expect(await fromUrl(listingId, 'https://nowhere.example/a.jpg', host.token)).toMatchObject({
      error: 'PhotoUnreachable',
    });
    expect(await fromUrl(listingId, 'https://img.example/photos/notes.pdf', host.token)).toMatchObject({
      error: 'UnsupportedPhotoType',
    });
    expect((await request('POST', `/listings/${listingId}/photos/from-url`, {}, host.token)).status).toBe(400);
    expect((await read(listingId, host.token)).photos).toEqual([]);
  });
});

describe('PUT /listings/{id}/photos/order and POST /listings/{id}/photos/{photo}/remove (feature listing-photos)', () => {
  it('puts the photos in a new order, the first the cover, and refuses an order that is not the same set', async () => {
    const host = await account('lp-host-5@example.com', ['host']);
    const listingId = await listing(host);
    const a = (await add(listingId, 'a.jpg', JPEG, host.token)).result as PhotoRead;
    const b = (await add(listingId, 'b.jpg', JPEG, host.token)).result as PhotoRead;
    const c = (await add(listingId, 'c.jpg', JPEG, host.token)).result as PhotoRead;

    const reordered = await reorder(listingId, [c.id, a.id, b.id], host.token);
    expect(reordered.status).toBe('SUCCESS');
    expect(reordered.result).toEqual({ photos: [c, a, b] });
    expect((await read(listingId, host.token)).photos).toEqual([c, a, b]);

    expect(await reorder(listingId, [a.id, b.id], host.token)).toMatchObject({ error: 'InvalidPhotoOrder' });
    expect(await reorder(listingId, [a.id, b.id, c.id, 'other'], host.token)).toMatchObject({
      error: 'InvalidPhotoOrder',
    });
    expect(
      (await request('PUT', `/listings/${listingId}/photos/order`, { photoIds: 'c,a,b' }, host.token)).status,
    ).toBe(400);
    expect((await read(listingId, host.token)).photos).toEqual([c, a, b]);
  });

  it('removes a photo, and the object is gone from the store once the fact is durable; a photo not there is refused', async () => {
    const host = await account('lp-host-6@example.com', ['host']);
    const listingId = await listing(host);
    const a = (await add(listingId, 'a.jpg', JPEG, host.token)).result as PhotoRead;
    const b = (await add(listingId, 'b.jpg', JPEG, host.token)).result as PhotoRead;
    expect((await fetch(a.url)).status).toBe(200);

    const removed = await remove(listingId, a.id, host.token);
    expect(removed.status).toBe('SUCCESS');
    expect(removed.result).toEqual({ photos: [b] });
    expect((await read(listingId, host.token)).photos).toEqual([b]);
    await eventually(async () => (await fetch(a.url)).status === 404);
    expect((await fetch(b.url)).status).toBe(200);

    expect(await remove(listingId, a.id, host.token)).toMatchObject({ status: 'ERROR', error: 'PhotoNotFound' });
  });
});

describe('Accounts → Listings: who may, and when (feature listing-photos)', () => {
  it('lets the host and a manager of the organisation Accounts made, refuses a stranger, and refuses every change on an archived listing', async () => {
    const owner = await account('lp-owner-7@example.com', ['host']);
    const manager = await account('lp-manager-7@example.com', ['host']);
    const stranger = await account('lp-stranger-7@example.com', ['host']);
    const listingId = await listing(owner);
    const organisationId = (await command('POST', '/organisations', { name: 'Casa Azul' }, owner.token)).result!
      .id as string;
    await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
    await command(
      'POST',
      `/organisations/${organisationId}/members`,
      { email: 'lp-manager-7@example.com', role: 'manager' },
      owner.token,
    );
    // The organisation made in Accounts is found on the listing by the id that very request answered, and its manager acts through it.
    expect((await read(listingId, owner.token)).organisationId).toBe(organisationId);

    const byOwner = (await add(listingId, 'a.jpg', JPEG, owner.token)).result as PhotoRead;
    const byManager = (await add(listingId, 'b.jpg', JPEG, manager.token)).result as PhotoRead;
    expect(byManager).toMatchObject({ type: 'image/jpeg' });
    expect(await add(listingId, 'c.jpg', JPEG, stranger.token)).toMatchObject({ error: 'NotYourListing' });
    expect(await fromUrl(listingId, 'https://img.example/photos/kitchen.png', stranger.token)).toMatchObject({
      error: 'NotYourListing',
    });
    expect(await reorder(listingId, [byManager.id, byOwner.id], stranger.token)).toMatchObject({
      error: 'NotYourListing',
    });
    expect(await remove(listingId, byOwner.id, stranger.token)).toMatchObject({ error: 'NotYourListing' });
    expect((await reorder(listingId, [byManager.id, byOwner.id], manager.token)).status).toBe('SUCCESS');
    expect((await remove(listingId, byOwner.id, manager.token)).status).toBe('SUCCESS');
    expect((await read(listingId, owner.token)).photos).toEqual([byManager]);

    expect((await command('POST', `/listings/${listingId}/archive`, undefined, owner.token)).status).toBe('SUCCESS');
    expect(await add(listingId, 'd.jpg', JPEG, owner.token)).toMatchObject({ error: 'ListingIsArchived' });
    expect(await fromUrl(listingId, 'https://img.example/photos/kitchen.png', owner.token)).toMatchObject({
      error: 'ListingIsArchived',
    });
    expect(await reorder(listingId, [byManager.id], owner.token)).toMatchObject({ error: 'ListingIsArchived' });
    expect(await remove(listingId, byManager.id, owner.token)).toMatchObject({ error: 'ListingIsArchived' });
    expect((await read(listingId, owner.token)).photos).toEqual([byManager]);
  });
});

describe('Listings → Booking: where the photos are read (feature listing-photos)', () => {
  it('carries them, the cover first, on the host’s listings and on the search, found by the id the add answered', async () => {
    const host = await account('lp-host-8@example.com', ['host']);
    const city = `Photoville-${Date.now()}`;
    const listingId = await listing(host, city);
    const a = (await add(listingId, 'a.jpg', JPEG, host.token)).result as PhotoRead;
    const b = (await add(listingId, 'b.png', PNG, host.token)).result as PhotoRead;
    await reorder(listingId, [b.id, a.id], host.token);
    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host.token)).status).toBe('SUCCESS');

    const mine = (await (await request('GET', '/listings/mine', undefined, host.token)).json()) as ListingRead[];
    expect(mine.find(each => each.id === listingId)!.photos).toEqual([b, a]);

    const found = (await (await request('GET', `/listings?city=${encodeURIComponent(city)}`)).json()) as ListingRead[];
    expect(found.map(each => [each.id, each.photos])).toEqual([[listingId, [b, a]]]);
    expect((await read(listingId)).photos).toEqual([b, a]);
  });
});

describe('Without a store (feature listing-photos)', () => {
  it('refuses an add by name, PhotosNotConfigured, and never 5xx; reading, ordering and removing need none', async () => {
    const bare = await createApplication();
    await bare.start(0);
    const at = `${bare.address}/${bare.apiPrefix}`;
    try {
      const host = await account('lp-host-9@example.com', ['host'], at);
      const drafted = await fetch(`${at}/listings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${host.token}` },
        body: JSON.stringify(DESCRIPTION),
      });
      const listingId = (await settled(((await drafted.json()) as { operationId: string }).operationId, host.token, at))
        .result!.id as string;

      const accepted = await addRaw(listingId, 'a.jpg', JPEG, host.token, at);
      expect(accepted.status).toBe(202);
      expect(
        await settled(((await accepted.json()) as { operationId: string }).operationId, host.token, at),
      ).toMatchObject({ status: 'ERROR', error: 'PhotosNotConfigured' });
      const listing = (await (
        await fetch(`${at}/listings/${listingId}`, { headers: { authorization: `Bearer ${host.token}` } })
      ).json()) as ListingRead;
      expect(listing.photos).toEqual([]);
      const ordered = await fetch(`${at}/listings/${listingId}/photos/order`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${host.token}` },
        body: JSON.stringify({ photoIds: [] }),
      });
      expect(
        await settled(((await ordered.json()) as { operationId: string }).operationId, host.token, at),
      ).toMatchObject({ status: 'SUCCESS', result: { photos: [] } });
    } finally {
      await bare.stop();
    }
  });
});
