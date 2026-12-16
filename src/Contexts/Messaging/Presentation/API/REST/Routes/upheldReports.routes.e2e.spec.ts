import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An upheld report hides its message from both parties of the conversation, for good: it is no longer read, and its files are no
 * longer served (feature 65, ADR 67). The report is made here and upheld by an administrator through Moderation's route; the
 * relationship Moderation → Messaging is what this file proves.
 */
const ADMIN = 'moderator-upheld@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

type Settled = { status: string; result?: { id: string }; error?: string };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

type Conversation = {
  id: string;
  messages: { id: string; senderId: string; text: string }[];
};

const read = async (id: string, token: string) => {
  const response = await request('GET', `/conversations/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Conversation };
};

const upload = (token: string, conversationId: string, name: string, bytes: Uint8Array) =>
  fetch(`${api}/conversations/${conversationId}/attachments?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
    body: new Uint8Array(bytes),
  });

const download = (id: string, token: string) =>
  fetch(`${api}/attachments/${id}`, { headers: { authorization: `Bearer ${token}` } });

const pdf = new TextEncoder().encode('%PDF-1.7\n' + 'pdf body '.repeat(50));

/** The reaction runs after the upholding commits, so the conversation is read again until the message is gone (or the bound ends). */
async function untilHidden(conversationId: string, token: string, messageId: string): Promise<Conversation> {
  let body = (await read(conversationId, token)).body;
  for (let attempt = 0; attempt < 200 && body.messages.some(each => each.id === messageId); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    body = (await read(conversationId, token)).body;
  }
  return body;
}

describe('Moderation → Messaging', () => {
  it('hides an upheld message from both parties and stops its files being served, once the administrator upholds the report', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('upheld-host@example.com', ['host']);
    const traveller = await account('upheld-traveller@example.com', ['traveller']);
    const listingId = await listing(host.token);

    const conversationId = (
      await command('POST', '/conversations', { listingId, text: 'Send money to me' }, traveller.token)
    ).result!.id;
    const uploaded = await upload(traveller.token, conversationId, 'id.pdf', pdf);
    const fileId = ((await uploaded.json()) as { id: string }).id;
    await command(
      'POST',
      `/conversations/${conversationId}/messages`,
      { text: 'My ID, as requested', attachmentIds: [fileId] },
      traveller.token,
    );
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Welcome' }, host.token);

    const before = (await read(conversationId, host.token)).body;
    const reportedMessage = before.messages.find(each => each.text === 'My ID, as requested')!;
    const reported = await command('POST', `/messages/${reportedMessage.id}/report`, { reason: 'A scam' }, host.token);
    expect(reported.status).toBe('SUCCESS');
    const reportId = reported.result!.id;

    // Moderation's route is served with awaitCommand: the outcome comes back with the answer, as 200 on success.
    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Scam confirmed' }, admin.token);
    expect(upheld.status).toBe(200);

    const seenByTraveller = await untilHidden(conversationId, traveller.token, reportedMessage.id);
    expect(seenByTraveller.messages.map(each => each.text)).toEqual(['Send money to me', 'Welcome']);
    expect((await read(conversationId, host.token)).body.messages.map(each => each.id)).not.toContain(
      reportedMessage.id,
    );
    expect((await download(fileId, traveller.token)).status).toBe(404);
    expect((await download(fileId, host.token)).status).toBe(404);
  });
});

describe('Moderation → Messaging', () => {
  it('hides the message of the report the report command answered, once that report is upheld by its id', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account('upheld-host-id@example.com', ['host']);
    const traveller = await account('upheld-traveller-id@example.com', ['traveller']);
    const listingId = await listing(host.token);
    const conversationId = (
      await command('POST', '/conversations', { listingId, text: 'Hello there' }, traveller.token)
    ).result!.id;
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Spam to hide' }, traveller.token);

    const message = (await read(conversationId, host.token)).body.messages.find(each => each.text === 'Spam to hide')!;
    const reported = await command('POST', `/messages/${message.id}/report`, { reason: 'Spam' }, host.token);
    const reportId = reported.result!.id;
    const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Spam confirmed' }, admin.token);
    expect(upheld.status).toBe(200);

    const seen = await untilHidden(conversationId, traveller.token, message.id);
    expect(seen.messages.map(each => each.id)).not.toContain(message.id);
  });
});
