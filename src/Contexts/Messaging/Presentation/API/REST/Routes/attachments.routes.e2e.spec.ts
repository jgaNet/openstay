import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A file uploaded to a conversation is attached to a message, and only the conversation's readers download it (feature 54).
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (base: string, method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: Record<string, unknown>; error?: { type: string } };

async function settled(base: string, operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${base}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(base: string, method: string, path: string, body: unknown, token: string) {
  const accepted = await request(base, method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(base, ((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function signIn(base: string, email: string): Promise<string> {
  const login = await request(base, 'POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request(api, 'POST', '/accounts', { email, password: 'a-long-password', roles });
  const signedUp = await settled(api, ((await accepted.json()) as { operationId: string }).operationId);
  const token = await signIn(api, email);
  return { token, id: signedUp.result as unknown as string };
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id as string;
  await command(api, 'POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

/** The file is the body, its name the query. */
const upload = (base: string, token: string, conversationId: string, name: string, bytes: Uint8Array) =>
  fetch(`${base}/conversations/${conversationId}/attachments?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
    body: new Uint8Array(bytes),
  });

const pdf = new TextEncoder().encode('%PDF-1.7\n' + 'pdf body '.repeat(50));
const png = Uint8Array.from([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  ...Array.from({ length: 300 }, (_, i) => i % 251),
]);

type Conversation = {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  messages: { id: string; text: string; attachments: { id: string; name: string; type: string; size: number }[] }[];
};

const read = async (base: string, id: string, token?: string) => {
  const response = await request(base, 'GET', `/conversations/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Conversation };
};

async function download(base: string, id: string, token?: string) {
  const response = await fetch(`${base}/attachments/${id}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

/** A conversation between a traveller and the host of a published listing, started with a first message. */
async function conversationBetween(tag: string) {
  const host = await account(`${tag}-host@example.com`, ['host']);
  const traveller = await account(`${tag}-traveller@example.com`, ['traveller']);
  const stranger = await account(`${tag}-stranger@example.com`, ['traveller']);
  const listingId = await listing(host.token);
  const started = await command(
    api,
    'POST',
    '/conversations',
    { listingId, text: 'Is the place quiet?' },
    traveller.token,
  );
  return { host, traveller, stranger, listingId, conversationId: started.result!.id as string };
}

describe('Attaching a file to a message', () => {
  it('uploads a file, answers its id, type and size, and attaches it to the next message', async () => {
    const { traveller, conversationId } = await conversationBetween('attach-1');

    const uploaded = await upload(api, traveller.token, conversationId, 'id.pdf', pdf);
    expect(uploaded.status).toBe(201);
    const file = (await uploaded.json()) as { id: string; type: string; size: number };
    expect(file).toEqual({ id: expect.any(String), type: 'application/pdf', size: pdf.length });

    const sent = await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'My ID, as requested', attachmentIds: [file.id] },
      traveller.token,
    );
    expect(sent.status).toBe('SUCCESS');

    const conversation = (await read(api, conversationId, traveller.token)).body;
    const last = conversation.messages.at(-1)!;
    expect(last.text).toBe('My ID, as requested');
    expect(last.attachments).toEqual([{ id: file.id, name: 'id.pdf', type: 'application/pdf', size: pdf.length }]);
    expect(conversation.messages[0].attachments).toEqual([]);
  });

  it('downloads an attached file byte for byte, with its type, to its readers and to nobody else', async () => {
    const { host, traveller, stranger, conversationId } = await conversationBetween('attach-2');
    const file = (await (await upload(api, traveller.token, conversationId, 'plan.png', png)).json()) as { id: string };
    await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'Plan', attachmentIds: [file.id] },
      traveller.token,
    );

    const asTraveller = await download(api, file.id, traveller.token);
    expect(asTraveller.status).toBe(200);
    expect(asTraveller.type).toBe('image/png');
    expect(asTraveller.bytes).toEqual(png);

    expect((await download(api, file.id, host.token)).bytes).toEqual(png);
    expect((await download(api, file.id, stranger.token)).status).toBe(404);
    expect((await download(api, file.id)).status).toBe(401);
  });

  it('lets only the uploader download a file until it is attached', async () => {
    const { host, traveller, conversationId } = await conversationBetween('attach-3');
    const file = (await (await upload(api, traveller.token, conversationId, 'id.pdf', pdf)).json()) as { id: string };

    expect((await download(api, file.id, host.token)).status).toBe(404);
    expect((await download(api, file.id, traveller.token)).status).toBe(200);
  });

  it("refuses a file of another type or size, and an upload attached twice or not the sender's, with the rule named", async () => {
    const { host, traveller, conversationId } = await conversationBetween('attach-4');

    const text = await upload(api, traveller.token, conversationId, 'notes.pdf', new TextEncoder().encode('hello'));
    expect(text.status).toBe(422);
    expect(await text.json()).toMatchObject({ error: 'UnsupportedAttachmentType' });

    const empty = await upload(api, traveller.token, conversationId, 'empty.pdf', new Uint8Array(0));
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: 'InvalidAttachmentSize' });

    const file = (await (await upload(api, traveller.token, conversationId, 'id.pdf', pdf)).json()) as { id: string };
    const byHost = await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'Not mine', attachmentIds: [file.id] },
      host.token,
    );
    expect(byHost).toMatchObject({ status: 'ERROR', error: { type: 'NotYourAttachment' } });

    await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'Once', attachmentIds: [file.id] },
      traveller.token,
    );
    const again = await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'Twice', attachmentIds: [file.id] },
      traveller.token,
    );
    expect(again).toMatchObject({ status: 'ERROR', error: { type: 'AttachmentAlreadyAttached' } });
  });

  it('Listings → Messaging: the conversation is about the listing Listings answered, and its host reads the file through it', async () => {
    const { host, traveller, listingId, conversationId } = await conversationBetween('attach-5');
    const file = (await (await upload(api, traveller.token, conversationId, 'id.pdf', pdf)).json()) as { id: string };
    await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'ID', attachmentIds: [file.id] },
      traveller.token,
    );

    const conversation = (await read(api, conversationId, host.token)).body;
    expect(conversation.listingId).toBe(listingId);
    expect(conversation.hostId).toBe(host.id);
    expect((await download(api, file.id, host.token)).bytes).toEqual(pdf);
  });

  it('Accounts → Messaging: the parties are the ids their sign-ups answered, and Messaging reads their uploads by them', async () => {
    const { host, traveller, conversationId } = await conversationBetween('attach-6');
    const file = (await (await upload(api, traveller.token, conversationId, 'id.pdf', pdf)).json()) as { id: string };
    await command(
      api,
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'ID', attachmentIds: [file.id] },
      traveller.token,
    );

    const conversation = (await read(api, conversationId, traveller.token)).body;
    expect(conversation.travellerId).toBe(traveller.id);
    expect(conversation.hostId).toBe(host.id);
    expect((await download(api, file.id, traveller.token)).status).toBe(200);
  });
});
