import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import sharp from 'sharp';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { OpenStayMcpServer, refusalOf, type McpSession } from './OpenStayMcpServer';

/**
 * The photos a host sends in ChatGPT, imported into a listing (feature import-listing-photos), end to end: the tool as `tools/list`
 * publishes it (OpenAI's file references, `openai/fileParams`), the files read from their temporary addresses behind the real
 * fetcher's guards, decoded and normalised by sharp, kept in the local stand-in of the bucket, and added to the listing in order; a
 * retry that adds nothing, a listing of another host that reads nothing, twenty photos at most when two imports race, and the
 * checklist's photos step. The temporary addresses are answered by a fake network given to the composition root: no Internet.
 */
const exposures = loadExposures(process.cwd());
/** A plain image of a colour far from its neighbours' (seed n), so that no two seeds encode to the same bytes. */
const colour = (n: number) => ({
  create: {
    width: 64,
    height: 48,
    channels: 3 as const,
    background: { r: (n * 37) % 256, g: (n * 91) % 256, b: (n * 53) % 256 },
  },
});

/** The files ChatGPT would hand over, by address; `fetched` lists every address read, in order. */
const FILES = new Map<string, () => Response>();
const fetched: string[] = [];
const photoNetwork = {
  fetch: (async (input: string | URL | Request) => {
    fetched.push(String(input));
    const answer = FILES.get(String(input));
    if (!answer) throw new Error(`ENOTFOUND ${String(input)}`);
    return answer();
  }) as typeof fetch,
  resolve: async (hostname: string) => {
    if (hostname === 'files.oaiusercontent.example') return ['93.184.216.40'];
    if (hostname === 'intranet.example') return ['10.0.0.8'];
    throw new Error('ENOTFOUND');
  },
};

let serial = 0;
/** A file ChatGPT gives: its id, and a temporary address that serves `bytes` (or the answer given). */
function chatgptFile(bytes: Uint8Array | (() => Response), name?: string) {
  const id = `file_${++serial}`;
  const url = `https://files.oaiusercontent.example/${id}?se=2026-12-08T11%3A00Z&sig=secret${serial}`;
  FILES.set(
    url,
    typeof bytes === 'function'
      ? bytes
      : () => new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]), { status: 200 }),
  );
  return { file_id: id, download_url: url, ...(name ? { file_name: name, mime_type: 'image/jpeg' } : {}) };
}

let app: FastifyApplication;
let api: string;
let images: { sideways: Uint8Array; png: Uint8Array; webp: Uint8Array; jpegs: Uint8Array[] };
beforeAll(async () => {
  app = await createApplication({ photosLocal: true, photoNetwork });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  const sideways = await sharp(colour(10))
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExifMerge({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '46/1 9/1 0/1' } })
    .toBuffer();
  images = {
    sideways: new Uint8Array(sideways),
    png: new Uint8Array(await sharp(colour(20)).png().toBuffer()),
    webp: new Uint8Array(await sharp(colour(30)).webp().toBuffer()),
    jpegs: await Promise.all(
      Array.from(
        { length: 24 },
        async (_, n) =>
          new Uint8Array(
            await sharp(colour(40 + n))
              .jpeg()
              .toBuffer(),
          ),
      ),
    ),
  };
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
  for (let attempt = 0; attempt < 600; attempt++) {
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

async function account(roles = ['host']): Promise<{ token: string; id: string; email: string }> {
  const email = `import.${++serial}.${Date.now()}@example.com`;
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id, email };
}

async function draft(host: { token: string }): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'Maison face à la mer',
      city: 'Châtelaillon-Plage',
      capacity: 4,
      nightlyPrice: 20000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
    },
    host.token,
  );
  return drafted.result!.id as string;
}

async function mcp(session: McpSession) {
  const server = new OpenStayMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'openstay', version: 'test' },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'chatgpt-like', version: 'test' });
  await client.connect(clientTransport);
  return { client, close: async () => (await client.close(), await server.close()) };
}
const asHost = (host: { id: string }): McpSession => ({
  auth: { subjectId: host.id, role: 'USER' },
  agent: { clientId: 'chatgpt', scopes: ['accommodation:read', 'accommodation:write'] },
});

type Imported = {
  listingId: string;
  listingStatus: string;
  results: {
    fileId: string;
    status: string;
    photoId?: string;
    url?: string;
    error?: { code: string; action: string };
  }[];
  summary: Record<string, number>;
  photos: { id: string; url: string; type: string }[];
};

describe('upload_listing_photos, as tools/list publishes it', () => {
  it('takes OpenAI’s file references at the root, says so in _meta, and leaves add_listing_photo as it was', async () => {
    const { client, close } = await mcp(asHost(await account()));
    const { tools } = await client.listTools();
    const tool = tools.find(each => each.name === 'upload_listing_photos')!;
    await close();

    expect(tool._meta).toMatchObject({ 'openai/fileParams': ['photos'] });
    expect(tool.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    type Schema = {
      required: string[];
      additionalProperties: boolean;
      properties: Record<string, unknown>;
      $defs: Record<string, unknown>;
    };
    const schema = tool.inputSchema as unknown as Schema;
    expect(schema.required).toEqual(['listingId', 'photos']);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.photos).toEqual({
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: { $ref: '#/$defs/OpenAIFile' },
    });
    expect(schema.$defs.OpenAIFile).toEqual({
      type: 'object',
      properties: {
        download_url: { type: 'string' },
        file_id: { type: 'string' },
        mime_type: { type: 'string' },
        file_name: { type: 'string' },
      },
      required: ['download_url', 'file_id'],
      additionalProperties: false,
    });
    expect(tool.outputSchema).toMatchObject({ required: expect.arrayContaining(['results', 'summary', 'photos']) });

    const before = tools.find(each => each.name === 'add_listing_photo')!;
    expect(before._meta).toMatchObject({ 'openai/fileParams': ['file'] });
    expect((before.inputSchema as unknown as Schema).properties).toHaveProperty('url');
  });
});

describe('Feature: native ChatGPT photo upload', () => {
  it('uploads three photos to a draft: kept in order, the first the cover, upright and without GPS, the draft still a draft', async () => {
    const host = await account();
    const listingId = await draft(host);
    const files = [chatgptFile(images.sideways, 'IMG_0001.HEIC'), chatgptFile(images.png), chatgptFile(images.webp)];
    const { client, close } = await mcp(asHost(host));

    const result = await client.callTool({ name: 'upload_listing_photos', arguments: { listingId, photos: files } });
    expect(result.isError).toBeFalsy();
    const answer = result.structuredContent as unknown as Imported;
    expect(answer.results.map(each => [each.fileId, each.status])).toEqual(
      files.map(file => [file.file_id, 'uploaded']),
    );
    expect(answer.summary).toEqual({
      requested: 3,
      uploaded: 3,
      alreadyImported: 0,
      rejected: 0,
      totalPhotos: 3,
      remainingSlots: 17,
    });
    expect(answer.listingStatus).toBe('draft');
    expect(answer.photos.map(each => each.type)).toEqual(['image/jpeg', 'image/png', 'image/webp']);

    // The listing as everyone reads it: the three photos, the sideways one first and so the cover, its bytes upright and bare.
    const read = (await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as {
      status: string;
      photos: { id: string; url: string }[];
    };
    expect(read.status).toBe('draft');
    expect(read.photos.map(each => each.id)).toEqual(answer.photos.map(each => each.id));
    const cover = Buffer.from(await (await fetch(read.photos[0].url)).arrayBuffer());
    const metadata = await sharp(cover).metadata();
    expect([metadata.width, metadata.height, metadata.exif]).toEqual([48, 64, undefined]);

    // Nothing of the temporary addresses is answered.
    expect(JSON.stringify(result)).not.toMatch(/sig=secret/);

    // The checklist sees the photos: the step is done, and named for the import.
    const checklist = (await client.callTool({ name: 'get_listing_checklist', arguments: { listingId } }))
      .structuredContent as { steps: { key: string; state: string; tool: string; current: Record<string, unknown> }[] };
    expect(checklist.steps.find(each => each.key === 'photos')).toMatchObject({
      state: 'done',
      tool: 'upload_listing_photos',
      current: { photos: 3 },
    });
    await close();
  });

  it('adds no duplicate when the same files are imported again, and reads none of them again', async () => {
    const host = await account();
    const listingId = await draft(host);
    const files = [chatgptFile(images.jpegs[0]), chatgptFile(images.jpegs[1])];
    const { client, close } = await mcp(asHost(host));
    const first = (await client.callTool({ name: 'upload_listing_photos', arguments: { listingId, photos: files } }))
      .structuredContent as unknown as Imported;
    fetched.length = 0;

    const again = (await client.callTool({ name: 'upload_listing_photos', arguments: { listingId, photos: files } }))
      .structuredContent as unknown as Imported;
    expect(again.results.map(each => each.status)).toEqual(['alreadyImported', 'alreadyImported']);
    expect(again.results.map(each => each.photoId)).toEqual(first.results.map(each => each.photoId));
    expect(again.summary).toMatchObject({ uploaded: 0, alreadyImported: 2, totalPhotos: 2 });
    expect(fetched).toEqual([]);

    // The same image under another file id is the same photo.
    const copy = (
      await client.callTool({
        name: 'upload_listing_photos',
        arguments: { listingId, photos: [chatgptFile(images.jpegs[0])] },
      })
    ).structuredContent as unknown as Imported;
    expect(copy.results[0]).toMatchObject({ status: 'alreadyImported', photoId: first.results[0].photoId });
    await close();
  });

  it('rejects an import into a listing of another host whole, and reads no file', async () => {
    const owner = await account();
    const listingId = await draft(owner);
    const intruder = await account();
    const { client, close } = await mcp(asHost(intruder));
    fetched.length = 0;

    const refused = refusalOf(
      (await client.callTool({
        name: 'upload_listing_photos',
        arguments: { listingId, photos: [chatgptFile(images.jpegs[2])] },
      })) as { isError?: boolean; content?: unknown[] },
    );
    expect(refused).toMatchObject({ error: 'NotYourListing' });
    expect(fetched).toEqual([]);
    const read = (await (await request('GET', `/listings/${listingId}`, undefined, owner.token)).json()) as {
      photos: unknown[];
    };
    expect(read.photos).toEqual([]);
    await close();
  });

  it('adds the good files of a mixed import and names each bad one: a forged type, a cut file, too large, a redirect inside, gone', async () => {
    const host = await account();
    const listingId = await draft(host);
    const whole = images.jpegs[3];
    const files = [
      chatgptFile(images.jpegs[4]),
      chatgptFile(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), 'holiday.jpg'),
      chatgptFile(whole.subarray(0, Math.floor(whole.length / 2))),
      chatgptFile(new Uint8Array(10_485_761).fill(0xff)),
      chatgptFile(() => new Response('', { status: 302, headers: { location: 'https://intranet.example/x.jpg' } })),
      chatgptFile(() => new Response('', { status: 403 })),
      chatgptFile(images.jpegs[5]),
    ];
    const { client, close } = await mcp(asHost(host));
    const answer = (await client.callTool({ name: 'upload_listing_photos', arguments: { listingId, photos: files } }))
      .structuredContent as unknown as Imported;
    await close();

    expect(answer.results.map(each => (each.error ? [each.error.code, each.error.action] : each.status))).toEqual([
      'uploaded',
      ['UnsupportedPhotoType', 'choose_another_file'],
      ['InvalidPhotoContent', 'choose_another_file'],
      ['InvalidPhotoSize', 'choose_another_file'],
      ['PhotoUrlNotAllowed', 'use_upload_page'],
      ['PhotoUnreachable', 'send_again'],
      'uploaded',
    ]);
    expect(answer.summary).toMatchObject({ uploaded: 2, rejected: 5, totalPhotos: 2 });
    expect(fetched).not.toContain('https://intranet.example/x.jpg');
  });

  it('never keeps more than twenty photos when two imports race near the limit', async () => {
    const host = await account();
    const listingId = await draft(host);
    const batch = (from: number) =>
      images.jpegs.slice(from, from + 12).map(bytes => {
        const file = chatgptFile(bytes);
        return { provider: 'openai', fileId: file.file_id, url: file.download_url };
      });
    const [left, right] = await Promise.all([
      command('POST', `/listings/${listingId}/photos/import`, { photos: batch(0) }, host.token),
      command('POST', `/listings/${listingId}/photos/import`, { photos: batch(12) }, host.token),
    ]);
    expect([left.status, right.status]).toEqual(['SUCCESS', 'SUCCESS']);
    const uploaded = [left, right].flatMap(each =>
      (each.result as unknown as Imported).results.filter(result => result.status === 'uploaded'),
    );
    const read = (await (await request('GET', `/listings/${listingId}`, undefined, host.token)).json()) as {
      photos: { id: string }[];
    };
    expect(read.photos).toHaveLength(20);
    expect(uploaded).toHaveLength(20);
    expect(new Set(read.photos.map(each => each.id))).toEqual(new Set(uploaded.map(each => each.photoId)));
  });

  it('refuses an import of no file by name over HTTP, behind the 202 (API-BODY-SHAPE)', async () => {
    const host = await account();
    const listingId = await draft(host);
    expect(await command('POST', `/listings/${listingId}/photos/import`, { photos: [] }, host.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidPhotoImport',
    });
    expect((await request('POST', `/listings/${listingId}/photos/import`, {}, host.token)).status).toBe(400);
    expect((await request('POST', `/listings/${listingId}/photos/import`, { photos: [] })).status).toBe(401);
  });
});

describe('Accounts → Listings', () => {
  it('lets a manager of an organisation made in Accounts, by the id it answered, import into a listing in it; a viewer may not', async () => {
    const owner = await account();
    const organisationId = (await command('POST', '/organisations', { name: 'Charente Lets' }, owner.token)).result!
      .id as string;
    const member = async (role: 'manager' | 'viewer') => {
      const person = await account();
      await command('POST', `/organisations/${organisationId}/members`, { email: person.email, role }, owner.token);
      return person;
    };
    const manager = await member('manager');
    const viewer = await member('viewer');
    const listingId = await draft(owner);
    await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
    const photo = () => {
      const file = chatgptFile(images.jpegs[6 + (serial % 10)]);
      return { provider: 'openai', fileId: file.file_id, url: file.download_url };
    };

    expect(
      await command('POST', `/listings/${listingId}/photos/import`, { photos: [photo()] }, viewer.token),
    ).toMatchObject({
      status: 'ERROR',
      error: 'NotYourListing',
    });
    const imported = await command(
      'POST',
      `/listings/${listingId}/photos/import`,
      { photos: [photo()] },
      manager.token,
    );
    expect(imported).toMatchObject({ status: 'SUCCESS', result: { listingId, summary: { uploaded: 1 } } });
    const read = (await (await request('GET', `/listings/${listingId}`, undefined, manager.token)).json()) as {
      organisationId: string;
      photos: unknown[];
    };
    expect(read).toMatchObject({ organisationId, photos: [expect.anything()] });
  });
});
