import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import sharp from 'sharp';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';

/**
 * The avatar a traveller sends their assistant, set as the photo of their passport (ADR 145), end to end: the tool as `tools/list`
 * publishes it (a file as ChatGPT gives it, `openai/fileParams`, or a public https address), the photo read behind the real
 * fetcher's guards, normalised by sharp and kept; an address Akoste may not fetch, one that gives nothing, a file that is no photo,
 * each refused by name; the photo removed; and the same through the API. The addresses are answered by a fake network: no Internet.
 */
const exposures = loadExposures(process.cwd());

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
    if (hostname === 'files.oaiusercontent.example' || hostname === 'images.example') return ['93.184.216.40'];
    if (hostname === 'intranet.example') return ['10.0.0.8'];
    throw new Error('ENOTFOUND');
  },
};

let serial = 0;
const served = (bytes: Uint8Array) => () => new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]), { status: 200 });

/** A file ChatGPT gives: its id, and a temporary address that serves `bytes`. */
function chatgptFile(bytes: Uint8Array) {
  const id = `file_${++serial}`;
  const url = `https://files.oaiusercontent.example/${id}?sig=secret${serial}`;
  FILES.set(url, served(bytes));
  return { file_id: id, download_url: url, file_name: 'me.jpg', mime_type: 'image/jpeg' };
}

let app: FastifyApplication;
let api: string;
let portrait: Uint8Array;
let square: Uint8Array;

beforeAll(async () => {
  app = await createApplication({ photoNetwork });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  portrait = new Uint8Array(
    await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 200, g: 120, b: 60 } } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '46/1 9/1 0/1' } })
      .toBuffer(),
  );
  square = new Uint8Array(
    await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 90, b: 160 } } })
      .png()
      .toBuffer(),
  );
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

async function account(): Promise<{ token: string; id: string }> {
  const email = `avatar.${++serial}.${Date.now()}@example.com`;
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function mcp(session: McpSession) {
  const server = new AkosteMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'akoste', version: 'test' },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'chatgpt-like', version: 'test' });
  await client.connect(clientTransport);
  return { client, close: async () => (await client.close(), await server.close()) };
}
const asTraveller = (traveller: { id: string }): McpSession => ({
  auth: { subjectId: traveller.id, role: 'USER' },
  agent: { clientId: 'chatgpt', scopes: ['profile:read', 'profile:write'] },
});

type Passport = { photo: { id: string; url: string; dataUrl?: string } | null };
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

async function photoOf(url: string, token: string) {
  const answer = await fetch(`${api}${url}`, { headers: { authorization: `Bearer ${token}` } });
  expect(answer.status).toBe(200);
  return sharp(Buffer.from(await answer.arrayBuffer())).metadata();
}

describe('the avatar a traveller sends their assistant', () => {
  it('is published as a tool that takes a file as ChatGPT gives it, or an address', async () => {
    const traveller = await account();
    const { client, close } = await mcp(asTraveller(traveller));
    try {
      const { tools } = await client.listTools();
      const set = tools.find(each => each.name === 'set_passport_photo')!;
      expect(set._meta).toMatchObject({ 'openai/fileParams': ['file'] });
      expect(Object.keys(set.inputSchema.properties ?? {}).sort()).toEqual(['file', 'url']);
      expect(tools.some(each => each.name === 'remove_passport_photo')).toBe(true);
      expect(tools.some(each => each.name === 'open_passport_photo_upload_link')).toBe(true);
    } finally {
      await close();
    }
  });

  it('sets the photo from a file sent in the conversation, normalised, upright and without metadata, then replaces it', async () => {
    const traveller = await account();
    const { client, close } = await mcp(asTraveller(traveller));
    try {
      const file = chatgptFile(portrait);
      const result = await client.callTool({ name: 'set_passport_photo', arguments: { file } });
      expect(result.isError).toBeFalsy();
      const passport = result.structuredContent as unknown as Passport;
      expect(passport.photo).toMatchObject({ url: `/accounts/passport-photos/${passport.photo!.id}` });
      expect(passport.photo!.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
      expect(fetched).toContain(file.download_url);

      const kept = await photoOf(passport.photo!.url, traveller.token);
      expect(kept.format).toBe('jpeg');
      // Turned upright: the stored image is as wide as the photo was tall, within 480 pixels a side.
      expect([kept.width, kept.height]).toEqual([480, 360]);
      expect(kept.exif).toBeUndefined();

      FILES.set('https://images.example/me.png', served(square));
      const replaced = (await client.callTool({
        name: 'set_passport_photo',
        arguments: { url: 'https://images.example/me.png' },
      })) as { structuredContent: unknown };
      const now = replaced.structuredContent as Passport;
      expect(now.photo!.id).not.toBe(passport.photo!.id);
      const gone = await fetch(`${api}${passport.photo!.url}`, {
        headers: { authorization: `Bearer ${traveller.token}` },
      });
      expect(gone.status).toBe(404);

      const removed = await client.callTool({ name: 'remove_passport_photo', arguments: {} });
      expect((removed.structuredContent as Passport).photo).toBeNull();
      expect(refusal(await client.callTool({ name: 'remove_passport_photo', arguments: {} }))).toMatchObject({
        error: 'NoPassportPhoto',
      });
    } finally {
      await close();
    }
  });

  it('refuses by name an address it may not fetch, one that gives nothing and a file that is no photo', async () => {
    const traveller = await account();
    const { client, close } = await mcp(asTraveller(traveller));
    try {
      const call = (args: Record<string, unknown>) => client.callTool({ name: 'set_passport_photo', arguments: args });
      expect(refusal(await call({ url: 'http://images.example/me.png' }))).toMatchObject({
        error: 'PassportPhotoUrlNotAllowed',
      });
      expect(refusal(await call({ url: 'https://intranet.example/me.png' }))).toMatchObject({
        error: 'PassportPhotoUrlNotAllowed',
      });
      // A public address that redirects to a private one is refused the same, and the private one is never fetched (PR 17).
      FILES.set(
        'https://images.example/moved.png',
        () => new Response(null, { status: 302, headers: { location: 'https://intranet.example/secret.png' } }),
      );
      expect(refusal(await call({ url: 'https://images.example/moved.png' }))).toMatchObject({
        error: 'PassportPhotoUrlNotAllowed',
      });
      expect(fetched).not.toContain('https://intranet.example/secret.png');
      // An address Akoste cannot read is answered with an upload link, opened then, where the person sets the photo instead.
      const unreachable = refusal(await call({ url: 'https://images.example/nothing.png' }));
      expect(unreachable).toMatchObject({ error: 'PassportPhotoUnreachable' });
      expect(unreachable?.uploadPage).toMatch(/\/passport-photo\/#[0-9a-f]{40}$/);
      expect(refusal(await call({ file: chatgptFile(new TextEncoder().encode('not a photo')) }))).toMatchObject({
        error: 'PassportPhotoRefused',
      });
      const mine = (await (
        await request('GET', '/accounts/me/passport', undefined, traveller.token)
      ).json()) as Passport;
      expect(mine.photo).toBeNull();
    } finally {
      await close();
    }
  });

  it('is set from an address through the API too, its outcome the photo', async () => {
    const traveller = await account();
    FILES.set('https://images.example/api.png', served(square));
    const accepted = await request(
      'POST',
      '/accounts/me/passport/photo/from-url',
      { url: 'https://images.example/api.png' },
      traveller.token,
    );
    expect(accepted.status).toBe(202);
    const done = await settled(((await accepted.json()) as { operationId: string }).operationId, traveller.token);
    expect(done.status).toBe('SUCCESS');
    expect(done.result).toEqual({ id: expect.any(String), url: `/accounts/passport-photos/${done.result!.id}` });

    expect(
      (await request('POST', '/accounts/me/passport/photo/from-url', { url: 'https://images.example/api.png' })).status,
    ).toBe(401);
    expect((await request('POST', '/accounts/me/passport/photo/from-url', {}, traveller.token)).status).toBe(400);
  });

  it('opens an upload link the person sets the photo through from their device, without signing in, once', async () => {
    const traveller = await account();
    const { client, close } = await mcp(asTraveller(traveller));
    let secret: string;
    try {
      const opened = (await client.callTool({ name: 'open_passport_photo_upload_link', arguments: {} }))
        .structuredContent as { url: string; expiresAt: string };
      expect(opened.url).toMatch(/\/passport-photo\/#[0-9a-f]{40}$/);
      expect(Date.parse(opened.expiresAt)).toBeGreaterThan(Date.now() + 29 * 60_000);
      secret = opened.url.split('#')[1];
    } finally {
      await close();
    }

    const link = `/passport-photo-upload-links/${secret}`;
    expect(await (await request('GET', link)).json()).toMatchObject({ status: 'open', hasPhoto: false });

    const put = (bytes: Uint8Array) =>
      fetch(`${api}${link}/photo`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
      });
    // A file that is no photo is refused, and leaves the link open.
    const refused = await put(new TextEncoder().encode('not a photo'));
    expect(refused.status).toBe(202);
    expect((await settled(((await refused.json()) as { operationId: string }).operationId)).error).toBe(
      'PassportPhotoRefused',
    );

    const sent = await put(portrait);
    expect(sent.status).toBe(202);
    const done = await settled(((await sent.json()) as { operationId: string }).operationId);
    expect(done.status).toBe('SUCCESS');
    const mine = (await (await request('GET', '/accounts/me/passport', undefined, traveller.token)).json()) as Passport;
    expect(mine.photo?.id).toBe(done.result!.id);
    expect((await photoOf(mine.photo!.url, traveller.token)).width).toBe(480);

    // The link took its photo: it is closed, and a second send is refused by name.
    expect(await (await request('GET', link)).json()).toMatchObject({ status: 'closed', hasPhoto: true });
    const again = await put(portrait);
    expect((await settled(((await again.json()) as { operationId: string }).operationId)).error).toBe(
      'PassportPhotoUploadLinkClosed',
    );
    expect((await request('GET', `/passport-photo-upload-links/${'0'.repeat(40)}`)).status).toBe(404);
  });

  it('opens the link through the API too, at once, for a signed-in caller only', async () => {
    const traveller = await account();
    const opened = await request('POST', '/accounts/me/passport/photo-upload-link/open', undefined, traveller.token);
    expect(opened.status).toBe(200);
    expect(await opened.json()).toEqual({
      url: expect.stringMatching(/#[0-9a-f]{40}$/),
      expiresAt: expect.any(String),
    });
    expect((await request('POST', '/accounts/me/passport/photo-upload-link/open')).status).toBe(401);
  });
});
