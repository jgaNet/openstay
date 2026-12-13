import sharp from 'sharp';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * « Ajoute ces photos à mon annonce Port Ouvert », as ChatGPT asks it (feature import-listing-photos, ADR 134): over the endpoint
 * ChatGPT connects to (Streamable HTTP, POST /mcp), with a token the authorization server delegated to the host, in raw JSON-RPC as
 * ChatGPT sends it, the files given as OpenAI documents them — `{ download_url, file_id, mime_type?, file_name? }`, one array at the
 * top level of the input. The tool is discovered as ChatGPT discovers it (tools/list, `openai/fileParams`, the scan's file schema),
 * then called: one photo, several, too large, a format Port Ouvert does not take, another host's listing, past twenty, a retry; each
 * photo kept is read back from the listing and fetched at its address. The temporary addresses are answered by a fake network given
 * to the composition root: no Internet. The authorization server is stood in for: `delegated:<subject>:<email>:<client>:<scopes>`.
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const authorizationServer = {
  async verify(token: string) {
    const [kind, subject, email, client, ...scopes] = token.split(':');
    if (kind !== 'delegated' || !subject) return null;
    return {
      issuer: ISSUER,
      subject,
      email: email || null,
      emailVerified: true,
      clientId: client || 'chatgpt',
      scopes: scopes.join(':').split(',').filter(Boolean),
      expiresAt: new Date(Date.now() + 3600_000),
      tokenId: null,
    };
  },
};

/** The files ChatGPT would hand over, by their temporary address; `fetched` lists every address read. */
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
    if (hostname === 'files.oaiusercontent.example') return ['93.184.216.41'];
    throw new Error('ENOTFOUND');
  },
};

let serial = 0;
/** A file as ChatGPT passes it, with the type and the name it says (neither trusted). */
function attached(bytes: Uint8Array, mime_type: string, file_name: string) {
  const file_id = `file-${Date.now()}-${++serial}`;
  const download_url = `https://files.oaiusercontent.example/${file_id}?se=2026-12-08T12%3A00Z&sig=secret${serial}`;
  FILES.set(download_url, () => new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]), { status: 200 }));
  return { download_url, file_id, mime_type, file_name };
}

const codes: string[] = [];
let app: FastifyApplication;
let api: string;
let endpoint: string;
const image = async (n: number, format: 'jpeg' | 'png' | 'webp' | 'gif') =>
  new Uint8Array(
    await sharp({
      create: {
        width: 40 + n,
        height: 30,
        channels: 3,
        background: { r: (n * 37) % 256, g: (n * 91) % 256, b: (n * 53) % 256 },
      },
    })
      [format]()
      .toBuffer(),
  );

beforeAll(async () => {
  app = await createApplication({
    photosLocal: true,
    photoNetwork,
    delegatedTokens: authorizationServer,
    authorizationServerDomain: 'tenant.example.auth0.com',
    mcpResource: 'https://api.openstay.example/mcp',
    emailVerificationCodes: { propose: () => codes.shift() ?? '000000' },
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  endpoint = `${app.address}/mcp`;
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

async function settled(operationId: string, token: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: { authorization: `Bearer ${token}` } })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(path: string, body: unknown, token: string) {
  const accepted = await request('POST', path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

/** A host with a verified email, as the delegation needs, a draft listing, and the token ChatGPT holds for them. */
async function host(): Promise<{ listingId: string; token: string; chatgpt: string }> {
  const email = `chatgpt-photos-${++serial}-${Date.now()}@example.com`;
  const created = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
  const { operationId } = (await created.json()) as { operationId: string };
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as { status: string };
    if (record.status === 'SUCCESS') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const { token } = (await (
    await request('POST', '/accounts/login', { email, password: 'a-long-password' })
  ).json()) as { token: string };
  codes.push('424242');
  await command('/accounts/me/email/verify-request', {}, token);
  await command('/accounts/me/email/verify', { code: '424242' }, token);
  const drafted = await command(
    '/listings',
    {
      title: 'Maison face à la mer',
      city: 'Châtelaillon-Plage',
      capacity: 4,
      nightlyPrice: 20000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
    },
    token,
  );
  return {
    listingId: drafted.result!.id,
    token,
    chatgpt: `delegated:auth0|chatgpt-${serial}:${email}:chatgpt:accommodation:read,accommodation:write`,
  };
}

/** One JSON-RPC message to the endpoint, as ChatGPT posts it. */
async function rpc(method: string, params: unknown, token?: string): Promise<Record<string, unknown>> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++serial, method, params }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

type Imported = {
  listingStatus: string;
  results: { fileId: string; status: string; photoId?: string; error?: { code: string; action: string } }[];
  summary: Record<string, number>;
  photos: { id: string; url: string; type: string }[];
};

const upload = async (token: string, listingId: string, photos: unknown[]) =>
  (await rpc('tools/call', { name: 'upload_listing_photos', arguments: { listingId, photos } }, token)).result as {
    isError?: boolean;
    structuredContent: Imported;
    content: { type: string; text: string }[];
  };

const listingOf = async (listingId: string, token: string) =>
  (await (await request('GET', `/listings/${listingId}`, undefined, token)).json()) as {
    status: string;
    photos: { id: string; url: string }[];
  };

describe('ChatGPT adds the photos a host attached to their listing, over POST /mcp', () => {
  it('discovers upload_listing_photos as ChatGPT reads tools/list: a top-level array of OpenAI files, and add_listing_photo beside it', async () => {
    const { result } = await rpc('tools/list', {});
    const tools = (result as { tools: Record<string, unknown>[] }).tools;
    const upload = tools.find(tool => tool.name === 'upload_listing_photos')!;
    const add = tools.find(tool => tool.name === 'add_listing_photo')!;
    expect(upload._meta).toMatchObject({ 'openai/fileParams': ['photos'] });
    expect(add._meta).toMatchObject({ 'openai/fileParams': ['file'] });
    const schema = upload.inputSchema as {
      properties: { photos: { type: string; items: { $ref: string } } };
      $defs: { OpenAIFile: { required: string[]; properties: Record<string, unknown> } };
    };
    expect(schema.properties.photos).toMatchObject({ type: 'array', items: { $ref: '#/$defs/OpenAIFile' } });
    expect(schema.$defs.OpenAIFile.required).toEqual(['download_url', 'file_id']);
    expect(Object.keys(schema.$defs.OpenAIFile.properties).sort()).toEqual([
      'download_url',
      'file_id',
      'file_name',
      'mime_type',
    ]);
    expect((add.inputSchema as { properties: Record<string, unknown> }).properties).toHaveProperty('url');
  });

  it('adds one photo, then several, in order: kept, read back on the listing, served at their address, the draft still a draft', async () => {
    const { listingId, token, chatgpt } = await host();
    const one = await upload(chatgpt, listingId, [attached(await image(1, 'jpeg'), 'image/jpeg', 'IMG_0001.jpg')]);
    expect(one.isError).toBeFalsy();
    expect(one.structuredContent.summary).toMatchObject({ requested: 1, uploaded: 1, totalPhotos: 1 });

    const files = [
      attached(await image(2, 'png'), 'image/png', 'salon.png'),
      attached(await image(3, 'webp'), 'image/webp', 'cuisine.webp'),
      attached(await image(4, 'jpeg'), 'image/jpeg', 'chambre.jpg'),
    ];
    const several = await upload(chatgpt, listingId, files);
    expect(several.structuredContent.results.map(each => [each.fileId, each.status])).toEqual(
      files.map(file => [file.file_id, 'uploaded']),
    );
    expect(several.structuredContent.summary).toMatchObject({ uploaded: 3, totalPhotos: 4, remainingSlots: 16 });
    expect(several.structuredContent.listingStatus).toBe('draft');
    // What the model reads too: the text content carries the same answer, and never a temporary address.
    expect(several.content[0].text).toContain('"uploaded"');
    expect(JSON.stringify(several)).not.toMatch(/sig=secret/);

    const listing = await listingOf(listingId, token);
    expect(listing.status).toBe('draft');
    expect(listing.photos.map(each => each.id)).toEqual(several.structuredContent.photos.map(each => each.id));
    for (const photo of listing.photos) {
      const served = await fetch(photo.url);
      expect(served.status).toBe(200);
      expect((await sharp(Buffer.from(await served.arrayBuffer())).metadata()).width).toBeGreaterThan(0);
    }
  });

  it('rejects a file past ten megabytes and a GIF by name, with what the host can do, and still adds the good one', async () => {
    const { listingId, token, chatgpt } = await host();
    const answer = await upload(chatgpt, listingId, [
      attached(new Uint8Array(10_485_761).fill(0xff), 'image/jpeg', 'panorama.jpg'),
      attached(await image(5, 'gif'), 'image/gif', 'anim.gif'),
      attached(await image(6, 'jpeg'), 'image/jpeg', 'terrasse.jpg'),
    ]);
    expect(answer.isError).toBeFalsy();
    expect(
      answer.structuredContent.results.map(each => (each.error ? [each.error.code, each.error.action] : each.status)),
    ).toEqual([
      ['InvalidPhotoSize', 'choose_another_file'],
      ['UnsupportedPhotoType', 'choose_another_file'],
      'uploaded',
    ]);
    expect(answer.structuredContent.summary).toMatchObject({ uploaded: 1, rejected: 2, totalPhotos: 1 });
    expect((await listingOf(listingId, token)).photos).toHaveLength(1);
  });

  it('refuses another host’s listing whole, before a file is read', async () => {
    const owner = await host();
    const intruder = await host();
    fetched.length = 0;
    const answer = await upload(intruder.chatgpt, owner.listingId, [
      attached(await image(7, 'jpeg'), 'image/jpeg', 'x.jpg'),
    ]);
    expect(answer.isError).toBe(true);
    expect(JSON.parse(answer.content[0].text)).toMatchObject({ error: 'NotYourListing' });
    expect(fetched).toEqual([]);
    expect((await listingOf(owner.listingId, owner.token)).photos).toEqual([]);
  });

  it('keeps twenty photos at most: the files past the room left are TooManyPhotos, and a full listing reads none', async () => {
    const { listingId, token, chatgpt } = await host();
    const first = await Promise.all(
      Array.from({ length: 18 }, async (_, n) => attached(await image(10 + n, 'jpeg'), 'image/jpeg', `p${n}.jpg`)),
    );
    expect((await upload(chatgpt, listingId, first)).structuredContent.summary).toMatchObject({ totalPhotos: 18 });
    const more = await Promise.all(
      Array.from({ length: 4 }, async (_, n) => attached(await image(40 + n, 'jpeg'), 'image/jpeg', `q${n}.jpg`)),
    );
    const answer = await upload(chatgpt, listingId, more);
    expect(answer.structuredContent.results.map(each => each.error?.code ?? each.status)).toEqual([
      'uploaded',
      'uploaded',
      'TooManyPhotos',
      'TooManyPhotos',
    ]);
    expect(answer.structuredContent.results[2].error?.action).toBe('remove_photos');
    expect((await listingOf(listingId, token)).photos).toHaveLength(20);
    fetched.length = 0;
    const full = await upload(chatgpt, listingId, [attached(await image(50, 'jpeg'), 'image/jpeg', 'r.jpg')]);
    expect(full.structuredContent.results[0].error?.code).toBe('TooManyPhotos');
    expect(fetched).toEqual([]);
  });

  it('adds nothing when ChatGPT calls again with the same files after a timeout', async () => {
    const { listingId, token, chatgpt } = await host();
    const files = [
      attached(await image(60, 'jpeg'), 'image/jpeg', 'a.jpg'),
      attached(await image(61, 'png'), 'image/png', 'b.png'),
    ];
    const first = await upload(chatgpt, listingId, files);
    const again = await upload(chatgpt, listingId, files);
    expect(again.structuredContent.results.map(each => each.status)).toEqual(['alreadyImported', 'alreadyImported']);
    expect(again.structuredContent.results.map(each => each.photoId)).toEqual(
      first.structuredContent.results.map(each => each.photoId),
    );
    expect((await listingOf(listingId, token)).photos).toHaveLength(2);
  });

  it('asks an anonymous caller to sign in, and adds nothing', async () => {
    const { listingId, token } = await host();
    const { result } = await rpc('tools/call', {
      name: 'upload_listing_photos',
      arguments: { listingId, photos: [attached(await image(70, 'jpeg'), 'image/jpeg', 'x.jpg')] },
    });
    const refused = result as { isError: boolean; content: { text: string }[] };
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.content[0].text)).toMatchObject({ error: 'AuthenticationRequired', status: 401 });
    expect((await listingOf(listingId, token)).photos).toEqual([]);
  });
});
