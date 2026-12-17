import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import sharp from 'sharp';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { UI_MIME_TYPE, VIEWS } from './apps';

/**
 * The listing preview as an MCP Apps host reads it (ADR 135), over POST /mcp in raw JSON-RPC: show_listing_preview is discovered with
 * its view (`_meta.ui.resourceUri`, ChatGPT's alias beside it), the view is listed and read as a `ui://` resource of type
 * `text/html;profile=mcp-app` with a policy that lets its frame load images from the photos' origin and connect nowhere, and the tool
 * answers the listing with its real photos, which load from that origin, and without the host's private arrival instructions, to the
 * host as to anyone; a draft is the host's only, and a client that renders no view reads the same answer as text. The photos are
 * added as ChatGPT adds them (upload_listing_photos, a fake network for their temporary addresses); the authorization server is
 * stood in for: `delegated:<subject>:<email>:<client>:<scopes>`.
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
    mcpResource: 'https://api.akoste.example/mcp',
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

/** An account with a verified email, as the delegation needs, and its token on the API. */
async function account(roles: string[]): Promise<{ token: string; email: string }> {
  const email = `preview-${++serial}-${Date.now()}@example.com`;
  const created = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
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
  return { token, email };
}

/** A host with a verified email, a draft listing, and the token ChatGPT holds for them. */
async function host(
  city = 'Châtelaillon-Plage',
): Promise<{ listingId: string; token: string; chatgpt: string; email: string }> {
  const { token, email } = await account(['host']);
  const drafted = await command(
    '/listings',
    {
      title: 'Maison face à la mer',
      city,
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
    email,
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

type Tool = {
  name: string;
  outputSchema?: { properties: Record<string, unknown>; required?: string[] };
  _meta?: Record<string, unknown>;
};
/** Whether a tool renders in a view: its `_meta.ui` names a resource (a tool a view only calls declares its visibility alone). */
const rendered = (tool: Tool): boolean =>
  Boolean((tool._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri);
type Listing = {
  id: string;
  status: string;
  title: string;
  photos: { id: string; url: string }[];
  arrivalInstructions?: unknown;
};
type Called = { isError?: boolean; structuredContent: Listing; content: { type: string; text: string }[] };

const INSTRUCTIONS = 'La boîte à clés est à gauche de la porte, code 2468.';
const call = async (name: string, args: Record<string, unknown>, token?: string) =>
  (await rpc('tools/call', { name, arguments: args }, token)).result as Called;

/** A draft with two photos, added as ChatGPT adds them, and private arrival instructions. */
async function listingWithPhotos() {
  const made = await host();
  const added = (
    await rpc(
      'tools/call',
      {
        name: 'upload_listing_photos',
        arguments: {
          listingId: made.listingId,
          photos: [
            attached(await image(1, 'jpeg'), 'image/jpeg', 'facade.jpg'),
            attached(await image(2, 'png'), 'image/png', 'salon.png'),
          ],
        },
      },
      made.chatgpt,
    )
  ).result as { isError?: boolean };
  expect(added.isError).toBeFalsy();
  const accepted = await request(
    'PUT',
    `/listings/${made.listingId}/arrival-instructions`,
    { instructions: INSTRUCTIONS },
    made.token,
  );
  expect(accepted.status).toBe(202);
  expect((await settled(((await accepted.json()) as { operationId: string }).operationId, made.token)).status).toBe(
    'SUCCESS',
  );
  return made;
}

describe('the listing preview, an MCP Apps view, over POST /mcp', () => {
  it('lists show_listing_preview with its view, and only the tools that render in one', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    const preview = tools.find(tool => tool.name === 'show_listing_preview')!;
    expect(preview._meta).toMatchObject({
      ui: { resourceUri: 'ui://akoste/listing-preview-v6.html', visibility: ['model', 'app'] },
      'openai/outputTemplate': 'ui://akoste/listing-preview-v6.html',
      securitySchemes: [{ type: 'noauth' }],
    });
    // What the view leaves out, the output schema leaves out: a client holds the answer to it.
    expect(preview.outputSchema!.properties).not.toHaveProperty('arrivalInstructions');
    expect(preview.outputSchema!.required).not.toContain('arrivalInstructions');
    expect(preview.outputSchema!.properties).toHaveProperty('photos');
    // Every other tool renders in no view.
    expect(
      tools
        .filter(rendered)
        .map(tool => tool.name)
        .sort(),
    ).toEqual([
      'edit_listing',
      'manage_listing_photos',
      'show_availability',
      'show_booking',
      'show_experience',
      'show_experiences',
      'show_host_dashboard',
      'show_listing_photos',
      'show_listing_preview',
      'show_my_passport',
      'show_quote',
      'show_search_results',
      'show_traveller_dashboard',
      'show_traveller_passport',
    ]);
    // No view is handed what is private to a listing, what binds an approval, the other party's contact or a credential, at any depth.
    const keys = (schema: unknown): string[] =>
      schema && typeof schema === 'object'
        ? Object.entries(schema as Record<string, unknown>).flatMap(([key, value]) =>
            key === 'properties' && value && typeof value === 'object'
              ? [...Object.keys(value), ...Object.values(value).flatMap(keys)]
              : keys(value),
          )
        : [];
    const PRIVATE = ['arrivalInstructions', 'digest', 'contact', 'email', 'phone', 'accessToken', 'token', 'secret'];
    for (const tool of tools.filter(rendered))
      expect({ tool: tool.name, private: keys(tool.outputSchema).filter(key => PRIVATE.includes(key)) }).toEqual({
        tool: tool.name,
        private: [],
      });
  });

  it('serves the view as a ui:// resource: self-contained HTML of the MCP Apps type, images from the photos’ origin only, no connection', async () => {
    const listed = ((await rpc('resources/list', {})).result as { resources: { uri: string; mimeType: string }[] })
      .resources;
    expect(listed).toContainEqual(
      expect.objectContaining({ uri: 'ui://akoste/listing-preview-v6.html', mimeType: UI_MIME_TYPE }),
    );
    const read = (await rpc('resources/read', { uri: 'ui://akoste/listing-preview-v6.html' })).result as {
      contents: {
        uri: string;
        mimeType: string;
        text: string;
        _meta: { ui: { csp: Record<string, string[]>; prefersBorder: boolean } };
      }[];
    };
    const [content] = read.contents;
    expect(content.mimeType).toBe('text/html;profile=mcp-app');
    expect(content.text).toMatch(/^<!doctype html>/i);
    // Nothing is loaded from elsewhere: no script, style or font by address, no fetch of its own.
    expect(content.text).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import|fetch\(|XMLHttpRequest|innerHTML/);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    expect(content._meta.ui.prefersBorder).toBe(true);
    expect((content._meta as Record<string, unknown>)['openai/widgetCSP']).toEqual({
      connect_domains: [],
      resource_domains: [new URL(app.address).origin],
    });
    const inList = (await rpc('resources/list', {})).result as { resources: { uri: string; _meta?: unknown }[] };
    expect(inList.resources.find(resource => resource.uri === content.uri)?._meta).toEqual(content._meta);
  });

  it('answers the host their draft with its real photos, which load from the declared origin, and never the arrival instructions', async () => {
    const { listingId, chatgpt } = await listingWithPhotos();
    const shown = await call('show_listing_preview', { listingId }, chatgpt);
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toMatchObject({ id: listingId, status: 'draft', title: 'Maison face à la mer' });
    expect(shown.structuredContent.photos).toHaveLength(2);
    expect(shown.structuredContent).not.toHaveProperty('arrivalInstructions');
    expect(shown.content[0].text).not.toContain(INSTRUCTIONS);
    expect(JSON.stringify(shown)).not.toContain(INSTRUCTIONS);

    const { contents } = (await rpc('resources/read', { uri: 'ui://akoste/listing-preview-v6.html' })).result as {
      contents: { _meta: { ui: { csp: { resourceDomains: string[] } } } }[];
    };
    for (const photo of shown.structuredContent.photos) {
      expect(contents[0]._meta.ui.csp.resourceDomains).toContain(new URL(photo.url).origin);
      const served = await fetch(photo.url);
      expect(served.status).toBe(200);
      expect(served.headers.get('content-type')).toMatch(/^image\//);
    }

    // The host's own read through the other tool still carries them: the view is what leaves them out.
    const details = await call('get_accommodation_details', { listingId }, chatgpt);
    expect(details.structuredContent.arrivalInstructions).toBe(INSTRUCTIONS);
  });

  it('shows a draft to no one but its host: anonymous and another host are refused by name, as the read refuses them', async () => {
    const { listingId } = await listingWithPhotos();
    const anonymous = await call('show_listing_preview', { listingId });
    expect(anonymous.isError).toBe(true);
    expect(JSON.parse(anonymous.content[0].text)).toMatchObject({ error: 'NotFound', status: 404 });
    const other = await host();
    const stranger = await call('show_listing_preview', { listingId }, other.chatgpt);
    expect(stranger.isError).toBe(true);
    expect(JSON.parse(stranger.content[0].text)).toMatchObject({ error: 'NotFound' });
  });

  it('answers a client that renders no view the same listing, as JSON text beside the structured content', async () => {
    const { listingId, chatgpt } = await listingWithPhotos();
    const shown = await call('show_listing_preview', { listingId }, chatgpt);
    expect(shown.content).toHaveLength(1);
    expect(shown.content[0].type).toBe('text');
    expect(JSON.parse(shown.content[0].text)).toEqual(shown.structuredContent);
  });

  it('keeps the listing resource on the tool without a view, which answers the host side in full', async () => {
    const { listingId, chatgpt } = await listingWithPhotos();
    const read = (await rpc('resources/read', { uri: `akoste://accommodations/${listingId}` }, chatgpt)).result as {
      contents: { mimeType: string; text: string }[];
    };
    expect(read.contents[0].mimeType).toBe('application/json');
    expect(JSON.parse(read.contents[0].text)).toMatchObject({ id: listingId, arrivalInstructions: INSTRUCTIONS });
  });

  it('refuses a resource no view is served at', async () => {
    const answer = await rpc('resources/read', { uri: 'ui://akoste/nothing.html' });
    expect(answer.error).toBeDefined();
  });
});

describe('the listing gallery, an MCP Apps view, over POST /mcp', () => {
  const GALLERY = 'ui://akoste/listing-gallery-v6.html';
  const photosOf = async (listingId: string, token: string) =>
    (await call('show_listing_photos', { listingId }, token)).structuredContent.photos.map(photo => photo.id);

  it('lists show_listing_photos with its view, its output the photos and what names them', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    const gallery = tools.find(tool => tool.name === 'show_listing_photos')!;
    expect(gallery._meta).toMatchObject({ ui: { resourceUri: GALLERY }, 'openai/outputTemplate': GALLERY });
    expect(Object.keys(gallery.outputSchema!.properties).sort()).toEqual(['id', 'photos', 'status', 'title']);
  });

  it('serves the gallery as one document under the same policy, what every view shares inlined', async () => {
    const listed = ((await rpc('resources/list', {})).result as { resources: { uri: string }[] }).resources;
    expect(listed.map(resource => resource.uri)).toEqual(
      expect.arrayContaining(['ui://akoste/listing-preview-v6.html', GALLERY]),
    );
    const [content] = (
      (await rpc('resources/read', { uri: GALLERY })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content.text).not.toContain('data-include');
    expect(content.text).toContain('globalThis.akosteView = function akosteView(');
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
  });

  it('answers the photos as they are after each change: imported, reordered, removed; and nothing else of the listing', async () => {
    const { listingId, chatgpt } = await listingWithPhotos();
    const shown = await call('show_listing_photos', { listingId }, chatgpt);
    expect(shown.isError).toBeFalsy();
    expect(Object.keys(shown.structuredContent).sort()).toEqual(['id', 'photos', 'status', 'title']);
    expect(JSON.stringify(shown)).not.toContain(INSTRUCTIONS);
    const [first, second] = await photosOf(listingId, chatgpt);

    const reordered = await call('reorder_listing_photos', { listingId, photoIds: [second, first] }, chatgpt);
    expect(reordered.isError).toBeFalsy();
    expect(await photosOf(listingId, chatgpt)).toEqual([second, first]);

    const removed = await call('remove_listing_photo', { listingId, photoId: second }, chatgpt);
    expect(removed.isError).toBeFalsy();
    expect(await photosOf(listingId, chatgpt)).toEqual([first]);

    await call(
      'upload_listing_photos',
      { listingId, photos: [attached(await image(5, 'webp'), 'image/webp', 'jardin.webp')] },
      chatgpt,
    );
    const after = await photosOf(listingId, chatgpt);
    expect(after).toHaveLength(2);
    expect(after[0]).toBe(first);
  });

  it('shows a draft’s photos to no one but its host', async () => {
    const { listingId } = await listingWithPhotos();
    const anonymous = await call('show_listing_photos', { listingId });
    expect(anonymous.isError).toBe(true);
    expect(JSON.parse(anonymous.content[0].text)).toMatchObject({ error: 'NotFound', status: 404 });
  });
});

describe('the search results, an MCP Apps view, over POST /mcp', () => {
  const RESULTS = 'ui://akoste/search-results-v6.html';
  type Found = { order: string; listings: Listing[] };

  it('lists show_search_results with its view, taking the search’s criteria and answering its shape', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: (Tool & { inputSchema: unknown })[] }).tools;
    const shown = tools.find(tool => tool.name === 'show_search_results')!;
    const search = tools.find(tool => tool.name === 'search_accommodations')!;
    expect(shown._meta).toMatchObject({ ui: { resourceUri: RESULTS }, 'openai/outputTemplate': RESULTS });
    expect(search._meta?.ui).toBeUndefined();
    expect(shown.inputSchema).toEqual(search.inputSchema);
    expect(shown.outputSchema).toEqual(search.outputSchema);
  });

  it('answers the listings the search finds, published only, with their real photos, as search_accommodations does', async () => {
    const city = `Vueville-${Date.now()}`;
    const { listingId, token, chatgpt } = await host(city);
    await command(`/listings/${listingId}/publish`, undefined, token);
    const draft = await host(city);
    const added = await call(
      'upload_listing_photos',
      { listingId: draft.listingId, photos: [attached(await image(7, 'jpeg'), 'image/jpeg', 'a.jpg')] },
      draft.chatgpt,
    );
    expect(added.isError).toBeFalsy();
    // Both in the same city, one published, one a draft: the search finds the first only.
    const shown = (await rpc('tools/call', { name: 'show_search_results', arguments: { city } })).result as {
      isError?: boolean;
      structuredContent: Found;
      content: { text: string }[];
    };
    const searched = (await rpc('tools/call', { name: 'search_accommodations', arguments: { city } }, chatgpt))
      .result as { structuredContent: Found };
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toEqual(searched.structuredContent);
    expect(JSON.parse(shown.content[0].text)).toEqual(shown.structuredContent);
    expect(shown.structuredContent.listings.every(listing => listing.status === 'published')).toBe(true);
    expect(shown.structuredContent.listings.map(listing => listing.id)).toEqual([listingId]);
  });

  it('answers an empty search as an empty list, which the view says in words', async () => {
    const shown = (
      await rpc('tools/call', { name: 'show_search_results', arguments: { city: `Nowhere-${Date.now()}` } })
    ).result as { isError?: boolean; structuredContent: Found };
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent.listings).toEqual([]);
  });

  it('serves the results view under the same policy', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: RESULTS })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content.text).toContain("'ui/message'");
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
  });
});

describe('the booking summary, an MCP Apps view, over POST /mcp', () => {
  const SUMMARY = 'ui://akoste/booking-summary-v6.html';
  type Summary = Record<string, unknown> & { id: string; lines: unknown[]; total: number };
  type Answered = { isError?: boolean; structuredContent: Summary; content: { text: string }[] };
  const reader = (email: string, scopes = 'booking:read') =>
    `delegated:auth0|reader-${++serial}:${email}:chatgpt:${scopes}`;
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const shown = async (name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Answered;

  /** A published listing, and a traveller who quoted a stay in it and asked to book it. */
  async function stay(): Promise<{
    owner: Awaited<ReturnType<typeof host>>;
    traveller: Awaited<ReturnType<typeof account>>;
    quoteId: string;
    bookingId: string;
  }> {
    const owner = await host(`Résumé-${Date.now()}`);
    await command(`/listings/${owner.listingId}/publish`, undefined, owner.token);
    const traveller = await account(['traveller']);
    const quoteId = (
      await command(
        '/quotes',
        { listingId: owner.listingId, checkIn: day(20), checkOut: day(23), guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('/bookings', { quoteId }, traveller.token)).result!.id;
    return { owner, traveller, quoteId, bookingId };
  }

  it('lists show_quote and show_booking with the summary, for a signed-in reader with booking:read, less the digest', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: (Tool & { inputSchema: unknown })[] }).tools;
    const byName = (name: string) => tools.find(tool => tool.name === name)!;
    for (const [name, read] of [
      ['show_quote', 'get_quote'],
      ['show_booking', 'get_booking'],
    ] as const) {
      const tool = byName(name);
      expect(tool._meta).toMatchObject({
        ui: { resourceUri: SUMMARY, visibility: ['model', 'app'] },
        'openai/outputTemplate': SUMMARY,
        securitySchemes: [{ type: 'oauth2', scopes: ['booking:read'] }],
      });
      expect(tool.inputSchema).toEqual(byName(read).inputSchema);
      expect(tool.outputSchema!.properties).not.toHaveProperty('digest');
      expect(tool.outputSchema!.required).not.toContain('digest');
      expect(byName(read).outputSchema!.properties).toHaveProperty('digest');
    }
    expect(byName('show_booking').outputSchema!.properties).not.toHaveProperty('contact');
  });

  it('answers a quote to the traveller who has it, as get_quote does, less its digest; to no one else', async () => {
    const { traveller, quoteId } = await stay();
    const token = reader(traveller.email);
    const summary = await shown('show_quote', { quoteId }, token);
    const read = await shown('get_quote', { quoteId }, token);
    expect(summary.isError).toBeFalsy();
    const { digest, ...rest } = read.structuredContent;
    expect(typeof digest).toBe('string');
    expect(summary.structuredContent).toEqual(rest);
    expect(JSON.parse(summary.content[0].text)).toEqual(summary.structuredContent);

    const someoneElse = await account(['traveller']);
    const refused = await shown('show_quote', { quoteId }, reader(someoneElse.email));
    expect(refused.isError).toBe(true);
    const anonymous = await shown('show_quote', { quoteId });
    expect(anonymous.isError).toBe(true);
  });

  it('answers a booking to its traveller and to its host, each with what cancelling now would refund them, never the contact', async () => {
    const { owner, traveller, bookingId } = await stay();
    const asTraveller = await shown('show_booking', { bookingId }, reader(traveller.email));
    expect(asTraveller.isError).toBeFalsy();
    expect(asTraveller.structuredContent).toMatchObject({
      id: bookingId,
      status: 'confirmed',
      payment: { status: 'due' },
      cancellationNow: { by: 'traveller' },
    });
    expect(asTraveller.structuredContent).not.toHaveProperty('digest');
    expect(asTraveller.structuredContent).not.toHaveProperty('contact');
    const read = await shown('get_booking', { bookingId }, reader(traveller.email));
    const rest = { ...read.structuredContent };
    delete rest.digest;
    delete rest.contact;
    expect(typeof read.structuredContent.digest).toBe('string');
    expect(asTraveller.structuredContent).toEqual(rest);

    const asHost = await shown('show_booking', { bookingId }, reader(owner.email));
    expect(asHost.isError).toBeFalsy();
    expect(asHost.structuredContent).toMatchObject({ id: bookingId, cancellationNow: { by: 'host' } });

    const withoutScope = await shown('show_booking', { bookingId }, reader(traveller.email, 'accommodation:read'));
    expect(withoutScope.isError).toBe(true);
  });

  it('serves the summary under the same policy, and the view calls no command', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: SUMMARY })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    expect(content.text).not.toMatch(/pay_booking|cancel_booking|request_approval/);
  });
});

describe('the availability calendar, an MCP Apps view, over POST /mcp', () => {
  const CALENDAR = 'ui://akoste/availability-calendar-v6.html';
  type Nights = { items: { date: string; available: boolean; source: string | null }[] };
  type Answered = { isError?: boolean; structuredContent: Nights; content: { text: string }[] };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  it('lists show_availability with its view, taking and answering what check_availability does', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: (Tool & { inputSchema: unknown })[] }).tools;
    const shown = tools.find(tool => tool.name === 'show_availability')!;
    const read = tools.find(tool => tool.name === 'check_availability')!;
    expect(shown._meta).toMatchObject({
      ui: { resourceUri: CALENDAR, visibility: ['model', 'app'] },
      'openai/outputTemplate': CALENDAR,
      securitySchemes: [{ type: 'noauth' }],
    });
    expect(read._meta?.ui).toBeUndefined();
    expect(shown.inputSchema).toEqual(read.inputSchema);
    expect(shown.outputSchema).toEqual(read.outputSchema);
  });

  it('answers the nights of a published listing, the ones its host blocked taken, as check_availability does', async () => {
    const { listingId, token } = await host(`Calendrier-${Date.now()}`);
    await command(`/listings/${listingId}/publish`, undefined, token);
    await command(`/listings/${listingId}/block`, { from: day(12), to: day(14) }, token);
    const range = { listingId, from: day(10), to: day(17) };
    const shown = (await rpc('tools/call', { name: 'show_availability', arguments: range })).result as Answered;
    const read = (await rpc('tools/call', { name: 'check_availability', arguments: range })).result as Answered;
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toEqual(read.structuredContent);
    expect(JSON.parse(shown.content[0].text)).toEqual(shown.structuredContent);
    expect(shown.structuredContent.items.map(night => night.available)).toEqual([
      true,
      true,
      false,
      false,
      true,
      true,
      true,
    ]);
  });

  it('refuses a range that makes no sense by name, which the view shows', async () => {
    const { listingId, token } = await host();
    await command(`/listings/${listingId}/publish`, undefined, token);
    const refused = (
      await rpc('tools/call', { name: 'show_availability', arguments: { listingId, from: day(10), to: day(5) } })
    ).result as Answered;
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.content[0].text)).toMatchObject({ status: 400 });
  });

  it('serves the calendar under the same policy', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: CALENDAR })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
  });
});

describe('the host dashboard, an MCP Apps view, over POST /mcp', () => {
  const DASHBOARD = 'ui://akoste/host-dashboard-v6.html';
  type Booking = Record<string, unknown> & { id: string; listingId: string; status: string };
  type Answered<T> = { isError?: boolean; structuredContent: { items: T[] }; content: { text: string }[] };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const reader = (email: string) =>
    `delegated:auth0|dashboard-${++serial}:${email}:chatgpt:booking:read,accommodation:read`;
  const shown = async <T>(name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Answered<T>;

  it('lists show_host_dashboard with its view, for a signed-in host with booking:read, without the contact', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: (Tool & { inputSchema: unknown })[] }).tools;
    const shownTool = tools.find(tool => tool.name === 'show_host_dashboard')!;
    const read = tools.find(tool => tool.name === 'get_host_bookings')!;
    expect(shownTool._meta).toMatchObject({
      ui: { resourceUri: DASHBOARD, visibility: ['model', 'app'] },
      'openai/outputTemplate': DASHBOARD,
      // The view reads it again for another range: ChatGPT passes a view's call on only to a tool that says it may.
      'openai/widgetAccessible': true,
      securitySchemes: [{ type: 'oauth2', scopes: ['booking:read'] }],
    });
    // What the view reads beside: tools without a view of their own, declared callable from one, under their own scopes.
    for (const [name, scope] of [
      ['get_my_listings', 'accommodation:read'],
      ['get_host_occupancy', 'booking:read'],
    ]) {
      const called = tools.find(tool => tool.name === name)!;
      expect(rendered(called)).toBe(false);
      expect(called._meta).not.toHaveProperty('openai/outputTemplate');
      expect(called._meta).toMatchObject({
        ui: { visibility: ['model', 'app'] },
        'openai/widgetAccessible': true,
        securitySchemes: [{ type: 'oauth2', scopes: [scope] }],
      });
    }
    expect(shownTool.inputSchema).toEqual(read.inputSchema);
    const items = (shownTool.outputSchema!.properties.items as { items: { properties: Record<string, unknown> } })
      .items;
    expect(items.properties).not.toHaveProperty('contact');
    expect(items.properties).toHaveProperty('payment');
  });

  it('answers the host’s bookings over the range, as get_host_bookings does, less the contact; and what the view reads beside', async () => {
    const owner = await host(`Tableau-${Date.now()}`);
    await command(`/listings/${owner.listingId}/publish`, undefined, owner.token);
    const traveller = await account(['traveller']);
    const quoteId = (
      await command(
        '/quotes',
        { listingId: owner.listingId, checkIn: day(3), checkOut: day(6), guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('/bookings', { quoteId }, traveller.token)).result!.id;
    const token = reader(owner.email);
    const range = { from: day(0), to: day(30) };

    const dashboard = await shown<Booking>('show_host_dashboard', range, token);
    const read = await shown<Booking>('get_host_bookings', range, token);
    expect(dashboard.isError).toBeFalsy();
    expect(dashboard.structuredContent.items.map(booking => booking.id)).toEqual([bookingId]);
    expect(dashboard.structuredContent.items[0]).toMatchObject({ listingId: owner.listingId, status: 'confirmed' });
    expect(dashboard.structuredContent.items[0]).not.toHaveProperty('contact');
    expect(dashboard.structuredContent.items).toEqual(
      read.structuredContent.items.map(booking => {
        const rest = { ...booking };
        delete rest.contact;
        return rest;
      }),
    );
    expect(JSON.parse(dashboard.content[0].text)).toEqual(dashboard.structuredContent);

    // What the view reads beside, with the same connection: the host's listings, and their occupancy over the range.
    const listings = await shown<{ id: string; title: string }>('get_my_listings', {}, token);
    expect(listings.structuredContent.items.map(listing => listing.id)).toContain(owner.listingId);
    const occupancy = await shown<{ listingId: string; bookedNights: number }>('get_host_occupancy', range, token);
    expect(occupancy.structuredContent.items).toContainEqual(
      expect.objectContaining({ listingId: owner.listingId, bookedNights: 3 }),
    );
  });

  it('answers an empty list over a range without a booking, as structured content and as text, and what the view reads beside still names the listings', async () => {
    const owner = await host(`Vide-${Date.now()}`);
    const token = reader(owner.email);
    const range = { from: day(400), to: day(431) };

    const dashboard = await rpc('tools/call', { name: 'show_host_dashboard', arguments: range }, token);
    expect(dashboard.error).toBeUndefined();
    const result = dashboard.result as Answered<Booking>;
    // An empty answer is an answer: no error, the shape the output schema says, the same as text, the view's to render.
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ items: [] });
    expect(JSON.parse(result.content[0].text)).toEqual({ items: [] });

    const listings = await shown<{ id: string }>('get_my_listings', {}, token);
    expect(listings.structuredContent.items.map(listing => listing.id)).toContain(owner.listingId);
    const occupancy = await shown<{ listingId: string; bookedNights: number }>('get_host_occupancy', range, token);
    expect(occupancy.isError).toBeFalsy();
    for (const entry of occupancy.structuredContent.items) expect(entry.bookedNights).toBe(0);
  });

  it('is refused to a caller who is not signed in, and to an account that is not a host', async () => {
    const range = { from: day(0), to: day(30) };
    expect((await shown('show_host_dashboard', range)).isError).toBe(true);
    const traveller = await account(['traveller']);
    const refused = await shown('show_host_dashboard', range, reader(traveller.email));
    expect(refused.isError).toBe(true);
    // The same status as GET /hosts/me/bookings answers.
    expect(JSON.parse(refused.content[0].text)).toMatchObject({ error: 'NotAHost', status: 403 });
  });

  it('serves the dashboard under the same policy', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: DASHBOARD })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    expect(content.text).not.toMatch(/accept_booking_request|decline_booking_request|request_approval/);
  });
});

describe('the traveller dashboard, an MCP Apps view, over POST /mcp', () => {
  const DASHBOARD = 'ui://akoste/traveller-dashboard-v1.html';
  type Booking = Record<string, unknown> & { id: string; listingId: string; status: string; stay?: string };
  type Answered<T> = { isError?: boolean; structuredContent: { items: T[] }; content: { text: string }[] };
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const reader = (email: string) =>
    `delegated:auth0|trips-${++serial}:${email}:chatgpt:booking:read,accommodation:read,payment:read,message:read`;
  const shown = async <T>(name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Answered<T>;

  it('lists show_traveller_dashboard with its view, for a signed-in traveller with booking:read, without the contact', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: (Tool & { inputSchema: unknown })[] }).tools;
    const shownTool = tools.find(tool => tool.name === 'show_traveller_dashboard')!;
    const read = tools.find(tool => tool.name === 'get_my_bookings')!;
    expect(shownTool._meta).toMatchObject({
      ui: { resourceUri: DASHBOARD, visibility: ['model', 'app'] },
      'openai/outputTemplate': DASHBOARD,
      securitySchemes: [{ type: 'oauth2', scopes: ['booking:read'] }],
    });
    expect(shownTool.inputSchema).toEqual(read.inputSchema);
    const items = (shownTool.outputSchema!.properties.items as { items: { properties: Record<string, unknown> } })
      .items;
    expect(items.properties).not.toHaveProperty('contact');
    expect(items.properties).not.toHaveProperty('digest');
    expect(items.properties).toHaveProperty('stay');
  });

  it('answers the traveller’s bookings as get_my_bookings does, each with its stay, less the contact; and what the view reads beside', async () => {
    const owner = await host(`Voyages-${Date.now()}`);
    await command(`/listings/${owner.listingId}/publish`, undefined, owner.token);
    const traveller = await account(['traveller']);
    const quoteId = (
      await command(
        '/quotes',
        { listingId: owner.listingId, checkIn: day(3), checkOut: day(6), guests: 2 },
        traveller.token,
      )
    ).result!.id;
    const bookingId = (await command('/bookings', { quoteId }, traveller.token)).result!.id;
    const token = reader(traveller.email);

    const dashboard = await shown<Booking>('show_traveller_dashboard', {}, token);
    const read = await shown<Booking>('get_my_bookings', {}, token);
    expect(dashboard.isError).toBeFalsy();
    expect(dashboard.structuredContent.items.map(booking => booking.id)).toEqual([bookingId]);
    expect(dashboard.structuredContent.items[0]).toMatchObject({
      listingId: owner.listingId,
      status: 'confirmed',
      stay: 'upcoming',
    });
    expect(dashboard.structuredContent.items).toEqual(
      read.structuredContent.items.map(booking => {
        const rest = { ...booking };
        delete rest.contact;
        return rest;
      }),
    );
    expect(JSON.parse(dashboard.content[0].text)).toEqual(dashboard.structuredContent);

    // What the view reads beside, with the same connection: the listing's name, the booking's payment, the favourites, the unread.
    const listing = (
      await rpc('tools/call', { name: 'get_accommodation_details', arguments: { listingId: owner.listingId } }, token)
    ).result as { structuredContent: { id: string; title: string } };
    expect(listing.structuredContent.id).toBe(owner.listingId);
    const payment = (await rpc('tools/call', { name: 'get_booking_payment', arguments: { bookingId } }, token))
      .result as {
      structuredContent: { bookingId: string; status: string };
    };
    expect(payment.structuredContent).toMatchObject({ bookingId, status: 'due' });
    expect((await shown('get_my_favourites', {}, token)).isError).toBeFalsy();
    expect(
      ((await rpc('tools/call', { name: 'get_unread_messages', arguments: {} }, token)).result as { isError?: boolean })
        .isError,
    ).toBeFalsy();
  });

  it('is refused to a caller who is not signed in', async () => {
    expect((await shown('show_traveller_dashboard', {})).isError).toBe(true);
  });

  it('serves the dashboard under the same policy, and the view runs no operation of its own', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: DASHBOARD })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    expect(content.text).not.toMatch(/pay_booking|confirm_arrival|cancel_booking|request_approval/);
  });
});

describe('the photo manager, an MCP Apps view that acts, over POST /mcp', () => {
  const MANAGER = 'ui://akoste/photo-manager-v6.html';
  type Photos = { id: string; url: string }[];

  it('lists manage_listing_photos with its view, for a signed-in host, answering the photos and what names them', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    const manager = tools.find(tool => tool.name === 'manage_listing_photos')!;
    expect(manager._meta).toMatchObject({
      ui: { resourceUri: MANAGER, visibility: ['model', 'app'] },
      'openai/outputTemplate': MANAGER,
      securitySchemes: [{ type: 'oauth2', scopes: ['accommodation:read'] }],
    });
    expect(Object.keys(manager.outputSchema!.properties).sort()).toEqual(['id', 'photos', 'status', 'title']);
    // The tools the view runs stay commands without a view of their own, declared callable from one.
    for (const name of ['reorder_listing_photos', 'remove_listing_photo']) {
      const called = tools.find(tool => tool.name === name)!;
      expect(rendered(called)).toBe(false);
      expect(called._meta).toMatchObject({ ui: { visibility: ['model', 'app'] }, 'openai/widgetAccessible': true });
    }
  });

  it('answers the host’s photos; what the view runs on the host’s gesture reorders and removes them, with the same connection', async () => {
    const { listingId, chatgpt } = await listingWithPhotos();
    const managed = await call('manage_listing_photos', { listingId }, chatgpt);
    expect(managed.isError).toBeFalsy();
    expect(Object.keys(managed.structuredContent).sort()).toEqual(['id', 'photos', 'status', 'title']);
    const [first, second] = managed.structuredContent.photos;

    const reordered = (
      await rpc(
        'tools/call',
        { name: 'reorder_listing_photos', arguments: { listingId, photoIds: [second.id, first.id] } },
        chatgpt,
      )
    ).result as { isError?: boolean; structuredContent: { photos: Photos } };
    expect(reordered.isError).toBeFalsy();
    expect(reordered.structuredContent.photos.map(photo => photo.id)).toEqual([second.id, first.id]);
    expect(
      (await call('manage_listing_photos', { listingId }, chatgpt)).structuredContent.photos.map(photo => photo.id),
    ).toEqual([second.id, first.id]);

    const removed = (
      await rpc('tools/call', { name: 'remove_listing_photo', arguments: { listingId, photoId: first.id } }, chatgpt)
    ).result as { isError?: boolean; structuredContent: { photos: Photos } };
    expect(removed.isError).toBeFalsy();
    expect(removed.structuredContent.photos.map(photo => photo.id)).toEqual([second.id]);

    // An order that is not the listing's photos is refused by name, as the view shows it.
    const stale = (
      await rpc(
        'tools/call',
        { name: 'reorder_listing_photos', arguments: { listingId, photoIds: [first.id, second.id] } },
        chatgpt,
      )
    ).result as { isError?: boolean; content: { text: string }[] };
    expect(stale.isError).toBe(true);
    expect(JSON.parse(stale.content[0].text)).toMatchObject({ error: 'InvalidPhotoOrder' });
  });

  it('is the host’s only: another host’s gesture is refused, and so is a caller not signed in', async () => {
    const { listingId } = await listingWithPhotos();
    expect((await call('manage_listing_photos', { listingId })).isError).toBe(true);
    const other = await host();
    const managed = await call('manage_listing_photos', { listingId }, other.chatgpt);
    expect(managed.isError).toBe(true);
    const photoId = 'any';
    const refused = (
      await rpc('tools/call', { name: 'remove_listing_photo', arguments: { listingId, photoId } }, other.chatgpt)
    ).result as { isError?: boolean };
    expect(refused.isError).toBe(true);
  });

  it('serves the manager under the same policy', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: MANAGER })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    // The view runs the photo tools and nothing that runs on an approval.
    expect(content.text).toContain("'reorder_listing_photos'");
    expect(content.text).toContain("'remove_listing_photo'");
    expect(content.text).not.toMatch(/publish_listing|request_approval|add_listing_photo|open_photo_upload_link/);
  });
});

describe('the listing editor, an MCP Apps view that acts, over POST /mcp', () => {
  const EDITOR = 'ui://akoste/listing-editor-v6.html';
  type Edited = { isError?: boolean; structuredContent: Record<string, unknown>; content: { text: string }[] };
  const run = async (name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Edited;

  it('lists edit_listing with its view, answering what the forms edit and nothing private', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    const editor = tools.find(tool => tool.name === 'edit_listing')!;
    expect(editor._meta).toMatchObject({
      ui: { resourceUri: EDITOR, visibility: ['model', 'app'] },
      securitySchemes: [{ type: 'oauth2', scopes: ['accommodation:read'] }],
    });
    expect(editor.outputSchema!.properties).not.toHaveProperty('arrivalInstructions');
    expect(editor.outputSchema!.properties).not.toHaveProperty('digest');
    expect(editor.outputSchema!.properties).toHaveProperty('houseRules');
  });

  it('saves each form through its tool with the host’s connection, and reads back what it saved', async () => {
    const { listingId, chatgpt } = await listingWithPhotos();
    const read = await run('edit_listing', { listingId }, chatgpt);
    expect(read.isError).toBeFalsy();
    expect(read.structuredContent).not.toHaveProperty('arrivalInstructions');
    expect(read.structuredContent).toMatchObject({ id: listingId, title: 'Maison face à la mer', nightlyPrice: 20000 });

    const described = await run(
      'describe_listing',
      {
        listingId,
        title: 'Maison face à l’océan',
        city: 'Châtelaillon-Plage',
        capacity: 5,
        nightlyPrice: 21050,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
        description: 'Une maison lumineuse, à deux pas de la plage.',
        bedrooms: 2,
      },
      chatgpt,
    );
    expect(described.isError).toBeFalsy();
    expect((await run('set_stay_limits', { listingId, minNights: 2, maxNights: 21 }, chatgpt)).isError).toBeFalsy();
    const rules = { pets: true, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '10:30' };
    expect((await run('declare_house_rules', { listingId, ...rules }, chatgpt)).isError).toBeFalsy();
    expect((await run('declare_amenities', { listingId, amenities: ['wifi', 'garden'] }, chatgpt)).isError).toBeFalsy();

    expect((await run('edit_listing', { listingId }, chatgpt)).structuredContent).toMatchObject({
      title: 'Maison face à l’océan',
      capacity: 5,
      nightlyPrice: 21050,
      cleaningFee: 2500,
      cancellationPolicy: 'moderate',
      description: 'Une maison lumineuse, à deux pas de la plage.',
      bedrooms: 2,
      minNights: 2,
      maxNights: 21,
      houseRules: rules,
      amenities: ['wifi', 'garden'],
    });

    // A value the listing does not allow is refused by its rule's name, which the view shows beside the form.
    const refused = await run('declare_amenities', { listingId, amenities: ['jacuzzi'] }, chatgpt);
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.content[0].text)).toMatchObject({ error: 'UnknownAmenity' });
  });

  it('is the host’s only', async () => {
    const { listingId } = await listingWithPhotos();
    expect((await run('edit_listing', { listingId })).isError).toBe(true);
    const other = await host();
    expect((await run('edit_listing', { listingId }, other.chatgpt)).isError).toBe(true);
    expect((await run('set_stay_limits', { listingId, minNights: 1, maxNights: 3 }, other.chatgpt)).isError).toBe(true);
  });

  it('serves the editor under the same policy, running no tool that needs an approval', async () => {
    const [content] = (
      (await rpc('resources/read', { uri: EDITOR })).result as {
        contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
      }
    ).contents;
    expect(content.mimeType).toBe(UI_MIME_TYPE);
    expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    expect(content.text).not.toMatch(/publish_listing|request_approval|set_arrival_instructions/);
  });
});

describe('the traveller passport, an MCP Apps view, over POST /mcp', () => {
  const PASSPORT = 'ui://akoste/traveller-passport-v3.html';
  type Answered = { isError?: boolean; structuredContent: Record<string, unknown> & { shown: string[] } };
  const reader = (email: string, scopes: string) => `delegated:auth0|reader-${++serial}:${email}:chatgpt:${scopes}`;
  const called = async (name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Answered;

  it('answers the traveller their own passport, as get_my_passport does, and the view changes what the host sees', async () => {
    const traveller = await account(['traveller']);
    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    expect(tools.find(tool => tool.name === 'show_my_passport')!._meta).toMatchObject({
      ui: { resourceUri: PASSPORT },
      securitySchemes: [{ type: 'oauth2', scopes: ['profile:read'] }],
    });
    const shown = await called('show_my_passport', {}, reader(traveller.email, 'profile:read'));
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toMatchObject({ shown: [], stamps: [] });
    expect(shown.structuredContent).toEqual(
      (await called('get_my_passport', {}, reader(traveller.email, 'profile:read'))).structuredContent,
    );

    const changed = await called(
      'set_passport_visibility',
      { shown: { city: true } },
      reader(traveller.email, 'profile:write'),
    );
    expect(changed.isError).toBeFalsy();
    expect(changed.structuredContent.shown).toEqual(['city']);

    expect((await called('show_my_passport', {})).isError).toBe(true);
    expect((await called('show_my_passport', {}, reader(traveller.email, 'booking:read'))).isError).toBe(true);
  });
});

describe('the traveller passport as the host reads it, an MCP Apps view, over POST /mcp', () => {
  const PASSPORT = 'ui://akoste/host-traveller-passport-v3.html';
  type Answered = { isError?: boolean; structuredContent: Record<string, unknown> };
  const reader = (email: string, scopes: string) => `delegated:auth0|reader-${++serial}:${email}:chatgpt:${scopes}`;
  const called = async (name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Answered;
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  it('answers the host of a request the passport get_traveller_passport answers, and anyone else the refusal', async () => {
    const owner = await host(`Passeport-${Date.now()}`);
    await command(`/listings/${owner.listingId}/publish`, undefined, owner.token);
    const traveller = await account(['traveller']);
    const accountId = (
      (await (await request('GET', '/accounts/me', undefined, traveller.token)).json()) as { id: string }
    ).id;
    const quoteId = (
      await command(
        '/quotes',
        { listingId: owner.listingId, checkIn: day(20), checkOut: day(23), guests: 2 },
        traveller.token,
      )
    ).result!.id;
    await command('/bookings', { quoteId }, traveller.token);
    await called('set_passport_visibility', { shown: { city: true } }, reader(traveller.email, 'profile:write'));

    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    expect(tools.find(tool => tool.name === 'show_traveller_passport')!._meta).toMatchObject({
      ui: { resourceUri: PASSPORT },
      securitySchemes: [{ type: 'oauth2', scopes: ['booking:read'] }],
    });
    const shown = await called('show_traveller_passport', { accountId }, reader(owner.email, 'booking:read'));
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toMatchObject({ accountId, visas: { emailVerified: true } });
    expect(shown.structuredContent).not.toHaveProperty('shown');
    expect(shown.structuredContent).toEqual(
      (await called('get_traveller_passport', { accountId }, reader(owner.email, 'booking:read'))).structuredContent,
    );

    const stranger = await account(['host']);
    expect(
      (await called('show_traveller_passport', { accountId }, reader(stranger.email, 'booking:read'))).isError,
    ).toBe(true);
    expect((await called('show_traveller_passport', { accountId })).isError).toBe(true);
  });
});

describe('the experiences, two MCP Apps views, over POST /mcp', () => {
  const RESULTS = 'ui://akoste/experience-results-v1.html';
  const PREVIEW = 'ui://akoste/experience-preview-v1.html';
  type Photo = { id: string; url: string };
  type Occurrence = { id: string; status: string; start: string };
  type Card = { id: string; title: string; cover: Photo | null; schedule: string; accessMode: string };
  type Page = { experiences: Card[]; nextCursor: string | null };
  type Shown = Record<string, unknown> & {
    id: string;
    status: string;
    title: string;
    photos: Photo[];
    nextOccurrences: Occurrence[];
    access: { mode: string; bookingUrl: string | null };
  };
  type Answered<T> = { isError?: boolean; structuredContent: T; content: { type: string; text: string }[] };
  const called = async <T>(name: string, args: Record<string, unknown>, token?: string) =>
    (await rpc('tools/call', { name, arguments: args }, token)).result as Answered<T>;
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  // A point of its own, far from any other suite's experiences, so that the search finds this one alone.
  const point = () => ({ latitude: -10 - Math.random() * 20, longitude: -150 + Math.random() * 40 });
  const BOOKING = 'https://kayak.example/book';

  /** An organiser's experience: described, placed, booked at the organiser's address, priced; published when asked. */
  async function experience({ publish }: { publish: boolean }) {
    const { token, email } = await account(['host']);
    const where = point();
    const id = (await command('/experiences', {}, token)).result!.id;
    const put = async (path: string, body: unknown) => {
      const accepted = await request('PUT', path, body, token);
      expect(accepted.status).toBe(202);
      expect((await settled(((await accepted.json()) as { operationId: string }).operationId, token)).status).toBe(
        'SUCCESS',
      );
    };
    await put(`/experiences/${id}`, {
      defaultLanguage: 'fr',
      title: 'Kayak <img src=x onerror=alert(1)>',
      description: 'Au pied des falaises.',
      categories: ['nature', 'sport'],
    });
    await put(`/experiences/${id}/location`, {
      ...where,
      address: 'Port de plaisance',
      city: 'Marseille',
      country: 'FR',
      timeZone: 'Europe/Paris',
    });
    await put(`/experiences/${id}/access`, { mode: 'external', bookingUrl: BOOKING });
    await put(`/experiences/${id}/price`, { free: false, perAdult: 3500, perChild: 2000, currency: 'EUR' });
    const uploaded = await fetch(`${api}/experiences/${id}/photos?name=falaises.jpg`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
      body: Buffer.from(await image(9, 'jpeg')),
    });
    expect(uploaded.status).toBe(202);
    expect((await settled(((await uploaded.json()) as { operationId: string }).operationId, token)).status).toBe(
      'SUCCESS',
    );
    if (publish) await command(`/experiences/${id}/publish`, undefined, token);
    return {
      id,
      token,
      where,
      chatgpt: `delegated:auth0|organiser-${++serial}:${email}:chatgpt:accommodation:read,accommodation:write`,
    };
  }

  it('lists show_experiences and show_experience with their views, taking what the reads take, never the digest', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: (Tool & { inputSchema: unknown })[] }).tools;
    const named = (name: string) => tools.find(tool => tool.name === name)!;
    expect(named('show_experiences')._meta).toMatchObject({
      ui: { resourceUri: RESULTS, visibility: ['model', 'app'] },
      'openai/outputTemplate': RESULTS,
      securitySchemes: [{ type: 'noauth' }],
    });
    expect(named('show_experience')._meta).toMatchObject({
      ui: { resourceUri: PREVIEW },
      'openai/outputTemplate': PREVIEW,
    });
    expect(named('search_experiences')._meta?.ui).toBeUndefined();
    expect(named('get_experience')._meta?.ui).toBeUndefined();
    expect(named('show_experiences').inputSchema).toEqual(named('search_experiences').inputSchema);
    expect(named('show_experiences').outputSchema).toEqual(named('search_experiences').outputSchema);
    expect(named('show_experience').inputSchema).toEqual(named('get_experience').inputSchema);
    expect(named('get_experience').outputSchema!.properties).toHaveProperty('digest');
    expect(named('show_experience').outputSchema!.properties).not.toHaveProperty('digest');
    expect(named('show_experience').outputSchema!.required).not.toContain('digest');
  });

  it('serves both views as ui:// resources under the same policy: one document, images from the photos’ origin, no connection', async () => {
    const listed = ((await rpc('resources/list', {})).result as { resources: { uri: string; mimeType: string }[] })
      .resources;
    for (const uri of [RESULTS, PREVIEW]) {
      expect(listed).toContainEqual(expect.objectContaining({ uri, mimeType: UI_MIME_TYPE }));
      const [content] = (
        (await rpc('resources/read', { uri })).result as {
          contents: { mimeType: string; text: string; _meta: { ui: { csp: Record<string, string[]> } } }[];
        }
      ).contents;
      expect(content.mimeType).toBe(UI_MIME_TYPE);
      expect(content.text).toMatch(/^<!doctype html>/i);
      expect(content.text).not.toContain('data-include');
      expect(content.text).toContain('globalThis.akosteView = function akosteView(');
      expect(content.text).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import|fetch\(|XMLHttpRequest|innerHTML/);
      expect(content._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: [new URL(app.address).origin] });
    }
    const preview = ((await rpc('resources/read', { uri: PREVIEW })).result as { contents: { text: string }[] })
      .contents[0].text;
    // The booking address is opened by the host, never in the frame.
    expect(preview).toContain("'ui/open-link'");
    expect(preview).not.toMatch(/location\.href\s*=|window\.open\(/);
  });

  it('answers the search as search_experiences does, to anyone: the published one, its cover from the declared origin', async () => {
    const published = await experience({ publish: true });
    const criteria = { lat: published.where.latitude, lng: published.where.longitude, radiusKm: 5 };
    const shown = await called<Page>('show_experiences', criteria);
    const searched = await called<Page>('search_experiences', criteria);
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toEqual(searched.structuredContent);
    expect(JSON.parse(shown.content[0].text)).toEqual(shown.structuredContent);
    expect(shown.structuredContent.experiences).toEqual([
      expect.objectContaining({ id: published.id, accessMode: 'external', schedule: 'none' }),
    ]);
    const cover = shown.structuredContent.experiences[0].cover!;
    expect(new URL(cover.url).origin).toBe(new URL(app.address).origin);
    expect((await fetch(cover.url)).headers.get('content-type')).toMatch(/^image\//);

    const refused = await called<Page>('show_experiences', { lat: 'north', lng: 5 });
    expect(refused.isError).toBe(true);
    expect(JSON.parse(refused.content[0].text)).toMatchObject({ error: 'InvalidSearchPoint' });
  });

  it('answers a published experience to anyone as get_experience does, less its digest; its dates, a cancelled one among them, beside', async () => {
    const published = await experience({ publish: true });
    const scheduled = await command(
      `/experiences/${published.id}/occurrences`,
      { start: `${day(10)}T18:00`, end: `${day(10)}T20:00`, capacity: 12, repeatWeeklyUntil: day(24) },
      published.token,
    );
    const ids = (scheduled.result as unknown as { ids: string[] }).ids;
    await command(`/occurrences/${ids[1]}/cancel`, undefined, published.token);

    const shown = await called<Shown>('show_experience', { experienceId: published.id });
    expect(shown.isError).toBeFalsy();
    expect(shown.structuredContent).toMatchObject({
      id: published.id,
      status: 'published',
      title: 'Kayak <img src=x onerror=alert(1)>',
      access: { mode: 'external', bookingUrl: BOOKING },
      price: { free: false, perAdult: 3500, indicative: true },
    });
    expect(shown.structuredContent).not.toHaveProperty('digest');
    expect(JSON.parse(shown.content[0].text)).toEqual(shown.structuredContent);
    const { digest, ...read } = (await called<Shown>('get_experience', { experienceId: published.id }))
      .structuredContent;
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(shown.structuredContent).toEqual(read);
    expect(shown.structuredContent.nextOccurrences.map(each => each.id)).toEqual([ids[0], ids[2]]);
    expect(shown.structuredContent.photos).toHaveLength(1);
    // What the view reads beside: every date, the cancelled one marked.
    const dates = await called<{ items: Occurrence[] }>('get_experience_occurrences', { experienceId: published.id });
    expect(dates.structuredContent.items.map(each => [each.id, each.status])).toEqual([
      [ids[0], 'scheduled'],
      [ids[1], 'cancelled'],
      [ids[2], 'scheduled'],
    ]);
  });

  it('shows a draft to its organiser side only, whose checklist the view reads beside; anyone else is refused by name', async () => {
    const draft = await experience({ publish: false });
    const anonymous = await called<Shown>('show_experience', { experienceId: draft.id });
    expect(anonymous.isError).toBe(true);
    expect(JSON.parse(anonymous.content[0].text)).toMatchObject({ error: 'NotFound', status: 404 });
    const other = await experience({ publish: false });
    expect((await called<Shown>('show_experience', { experienceId: draft.id }, other.chatgpt)).isError).toBe(true);

    const own = await called<Shown>('show_experience', { experienceId: draft.id }, draft.chatgpt);
    expect(own.isError).toBeFalsy();
    expect(own.structuredContent).toMatchObject({ id: draft.id, status: 'draft' });
    expect(own.structuredContent).not.toHaveProperty('digest');
    const checklist = await called<{ publishBlockers: unknown[]; steps: { key: string; done: boolean }[] }>(
      'get_experience_checklist',
      { experienceId: draft.id },
      draft.chatgpt,
    );
    expect(checklist.isError).toBeFalsy();
    expect(checklist.structuredContent.publishBlockers).toEqual([]);
    expect(checklist.structuredContent.steps).toContainEqual({ key: 'photos', done: true, required: false });
    // Read beside the view by anyone else, it is refused, and the view shows no checklist.
    expect((await called('get_experience_checklist', { experienceId: draft.id })).isError).toBe(true);
  });
});

describe('the tools a view calls, over POST /mcp', () => {
  it('declares every tool a view renders or calls callable from a view, and no other', async () => {
    const tools = ((await rpc('tools/list', {})).result as { tools: Tool[] }).tools;
    const named = (name: string) => tools.find(tool => tool.name === name);
    // Each tool a view's HTML calls through the host is one its View declares, or one that renders the view.
    for (const view of VIEWS) {
      const html = readFileSync(join(process.cwd(), view.file), 'utf8');
      const renders = tools.filter(
        tool => (tool._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri === view.uri,
      );
      const called = [
        ...html.matchAll(/\b(?:call|command|act)\(\s*'([a-z_]+)'/g),
        ...html.matchAll(/^\s*'([a-z_]+)',$/gm),
      ]
        .map(match => match[1])
        .filter(name => named(name));
      for (const name of called)
        expect({
          view: view.name,
          name,
          declared: [...(view.calls ?? []), ...renders.map(tool => tool.name)].includes(name),
        }).toEqual({
          view: view.name,
          name,
          declared: true,
        });
      for (const name of view.calls ?? [])
        expect({ view: view.name, name, exists: Boolean(named(name)) }).toEqual({
          view: view.name,
          name,
          exists: true,
        });
    }
    const accessible = new Set([
      ...VIEWS.flatMap(view => view.calls ?? []),
      ...tools.filter(rendered).map(tool => tool.name),
    ]);
    for (const tool of tools)
      expect({ tool: tool.name, accessible: tool._meta?.['openai/widgetAccessible'] === true }).toEqual({
        tool: tool.name,
        accessible: accessible.has(tool.name),
      });
  });
});
