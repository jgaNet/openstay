import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An administrator writes as the Akoste team (ADR 133), over HTTP: to one account, which reads it in its conversation with the team,
 * is told of it as of any new message, and answers; to every host, every traveller or everyone, counted before it is sent and written
 * in the conversation of each account it reaches; refused to anyone who is not an administrator, and for a chosen account that is not
 * open. The administrators read every conversation with the team, with what the accounts wrote that none of them read, and each of
 * them is told when an account writes to the team (ADR 153); the audit log keeps each message to a group once.
 */

type Offer = { id: string; kind: string; accountId: string; conversationId: string };
type Settled = { id: string; status: string; error?: string; result?: Record<string, unknown> };

const ADMIN = 'team-admin@example.com';
const offers: Offer[] = [];
let service: Server;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  service = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      offers.push(JSON.parse(body) as Offer);
      response.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  const notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    notifyUrl,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
  await new Promise(resolve => service.close(resolve));
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[] = ['traveller']): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string): Promise<string> {
  const draft = await command(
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
  );
  return draft.result!.id as string;
}

const get = async <T>(path: string, token: string): Promise<{ status: number; body: T }> => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as T };
};

type MyConversation = {
  id: string | null;
  messages: { fromTeam: boolean; text: string; senderId?: string }[];
  unread: number;
};
type ForTeam = { id: string; accountId: string; email: string | null; messages: { senderId: string; fromTeam: boolean; text: string }[]; unread: number }; // prettier-ignore
type ListItem = { id: string; accountId: string; email: string | null; lastMessage: { text: string; fromTeam: boolean }; unread: number }; // prettier-ignore

async function untilOffered(conversationId: string, count: number): Promise<Offer[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = offers.filter(offer => offer.conversationId === conversationId);
    if (mine.length >= count) return mine;
    await sleep(25);
  }
  throw new Error(`The conversation ${conversationId} was never offered ${count} notices`);
}

async function auditEntries(
  subjectId: string,
  token: string,
): Promise<{ action: string; subjectId: string; adminId: string; note: string | null }[]> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const entries = (await (
      await request('GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token)
    ).json()) as { action: string; subjectId: string; adminId: string; note: string | null }[];
    if (Array.isArray(entries) && entries.length) return entries;
    await sleep(25);
  }
  return [];
}

describe('The Akoste team writes to accounts (ADR 133)', () => {
  let admin: { token: string; id: string };
  let traveller: { token: string; id: string };
  let host: { token: string; id: string };

  beforeAll(async () => {
    admin = await account(ADMIN);
    traveller = await account('team-traveller@example.com');
    host = await account('team-host@example.com', ['host']);
    await listing(host.token);
  });

  it('writes to one account, which reads it as the team’s, is told of it, answers, and reads it once', async () => {
    const empty = await get<MyConversation>('/team-conversation', traveller.token);
    expect(empty).toEqual({ status: 200, body: { id: null, messages: [], unread: 0 } });

    const sent = await command(
      'POST',
      '/team-messages',
      { audience: { kind: 'accounts', accountIds: [traveller.id] }, text: 'Welcome to Akoste' },
      admin.token,
    );
    expect(sent.status).toBe('SUCCESS');
    expect(sent.result).toEqual(expect.objectContaining({ recipients: 1, conversationId: expect.any(String) }));
    const conversationId = sent.result!.conversationId as string;

    const mine = await get<MyConversation>('/team-conversation', traveller.token);
    expect(mine.body).toEqual({
      id: conversationId,
      messages: [expect.objectContaining({ fromTeam: true, text: 'Welcome to Akoste' })],
      unread: 1,
    });
    expect(mine.body.messages[0].senderId).toBeUndefined();
    expect((await get<{ total: number }>('/conversations/unread', traveller.token)).body.total).toBe(1);

    const [offer] = await untilOffered(conversationId, 1);
    expect(offer).toEqual(expect.objectContaining({ kind: 'message', accountId: traveller.id, conversationId }));

    const answered = await command('POST', '/team-conversation/messages', { text: 'Thank you!' }, traveller.token);
    expect(answered.result).toEqual({ conversationId });
    await command('POST', `/team-conversations/${conversationId}/read`, undefined, traveller.token);
    expect((await get<MyConversation>('/team-conversation', traveller.token)).body.unread).toBe(0);

    const list = await get<ListItem[]>('/team-conversations', admin.token);
    expect(list.body).toEqual([
      expect.objectContaining({
        id: conversationId,
        accountId: traveller.id,
        email: 'team-traveller@example.com',
        lastMessage: expect.objectContaining({ text: 'Thank you!', fromTeam: false }),
        unread: 1,
      }),
    ]);
    const forTeam = await get<ForTeam>(`/team-conversations/${conversationId}`, admin.token);
    expect(forTeam.body.messages.map(each => [each.senderId, each.fromTeam])).toEqual([
      [admin.id, true],
      [traveller.id, false],
    ]);
    await command('POST', `/team-conversations/${conversationId}/read`, undefined, admin.token);
    expect((await get<ForTeam>(`/team-conversations/${conversationId}`, admin.token)).body.unread).toBe(0);
    // The account's answer is told to the administrator, as a message to the team (ADR 153): the account is not told of its own.
    const both = await untilOffered(conversationId, 2);
    expect(both[1]).toEqual(expect.objectContaining({ kind: 'team-message', accountId: admin.id, conversationId }));
    await sleep(100);
    expect(offers.filter(each => each.conversationId === conversationId)).toHaveLength(2);
  });

  it('counts each group, writes to it in the conversation of every account it holds, and writes it down once', async () => {
    const hosts = await get<{ recipients: number; unknown: string[] }>(
      '/team-messages/audience?kind=hosts',
      admin.token,
    );
    expect(hosts.body).toEqual({ recipients: 1, unknown: [], digest: expect.any(String) });
    const everyone = await get<{ recipients: number }>('/team-messages/audience?kind=everyone', admin.token);
    // Everyone but the administrator who writes.
    expect(everyone.body.recipients).toBe(2);
    const nobody = await get<{ recipients: number }>('/team-messages/audience?kind=travellers', admin.token);
    expect(nobody.body.recipients).toBe(0);

    const refused = await command(
      'POST',
      '/team-messages',
      { audience: { kind: 'travellers' }, text: 'Hi' },
      admin.token,
    );
    expect(refused).toEqual(expect.objectContaining({ status: 'ERROR', error: 'NoRecipients' }));

    const sent = await command(
      'POST',
      '/team-messages',
      { audience: { kind: 'everyone' }, text: 'The terms change on 1 January' },
      admin.token,
    );
    expect(sent.result).toEqual(expect.objectContaining({ recipients: 2, conversationId: null }));
    expect((await get<MyConversation>('/team-conversation', admin.token)).body.id).toBeNull();

    for (const each of [traveller, host]) {
      const mine = await get<MyConversation>('/team-conversation', each.token);
      expect(mine.body.messages.at(-1)).toEqual(
        expect.objectContaining({ fromTeam: true, text: 'The terms change on 1 January' }),
      );
    }
    const [entry] = await auditEntries(sent.result!.broadcastId as string, admin.token);
    expect(entry).toEqual(expect.objectContaining({ action: 'accounts-messaged', note: 'everyone: 2 account(s)' }));
  });

  it('is refused to anyone who is not an administrator, and for a chosen account that is not open', async () => {
    const refused = await command(
      'POST',
      '/team-messages',
      { audience: { kind: 'everyone' }, text: 'Hello all' },
      traveller.token,
    );
    expect(refused).toEqual(expect.objectContaining({ status: 'ERROR', error: 'NotAnAdministrator' }));
    expect((await get('/team-conversations', traveller.token)).status).toBe(403);
    expect((await get('/team-messages/audience?kind=everyone', traveller.token)).status).toBe(403);

    const unknown = await command(
      'POST',
      '/team-messages',
      { audience: { kind: 'accounts', accountIds: [traveller.id, 'nobody'] }, text: 'Hello' },
      admin.token,
    );
    expect(unknown).toEqual(expect.objectContaining({ status: 'ERROR', error: 'UnknownRecipients' }));
    const counted = await get<{ unknown: string[] }>(
      `/team-messages/audience?kind=accounts&accountIds=${traveller.id},nobody`,
      admin.token,
    );
    expect(counted.body.unknown).toEqual(['nobody']);

    const invalid = await command('POST', '/team-messages', { audience: { kind: 'admins' }, text: 'Hi' }, admin.token);
    expect(invalid).toEqual(expect.objectContaining({ status: 'ERROR', error: 'InvalidAudience' }));
    expect((await request('POST', '/team-messages', { text: 'Hi' }, admin.token)).status).toBe(400);
    expect((await request('GET', '/team-conversation')).status).toBe(401);
  });

  it('lets an account write to the team first, and hides its conversation from other accounts', async () => {
    const newcomer = await account('team-newcomer@example.com');
    const written = await command('POST', '/team-conversation/messages', { text: 'A question' }, newcomer.token);
    const conversationId = written.result!.conversationId as string;

    const list = await get<ListItem[]>('/team-conversations', admin.token);
    expect(list.body[0]).toEqual(expect.objectContaining({ id: conversationId, unread: 1 }));
    // Each administrator is told, by email and push, that an account wrote to the team (ADR 153).
    const [told] = await untilOffered(conversationId, 1);
    expect(told).toEqual(expect.objectContaining({ kind: 'team-message', accountId: admin.id, conversationId }));

    const stranger = await command('POST', `/team-conversations/${conversationId}/read`, undefined, traveller.token);
    expect(stranger).toEqual(expect.objectContaining({ status: 'ERROR', error: 'NotFound' }));
  });

  it('counts nothing new to an administrator in its own conversation with the team, which it reads as the account it is', async () => {
    const written = await command('POST', '/team-conversation/messages', { text: 'A note to the team' }, admin.token);
    const conversationId = written.result!.conversationId as string;

    const list = await get<ListItem[]>('/team-conversations', admin.token);
    expect(list.body.find(each => each.id === conversationId)).toEqual(expect.objectContaining({ unread: 0 }));
    expect(await command('POST', `/team-conversations/${conversationId}/read`, undefined, admin.token)).toEqual(
      expect.objectContaining({ status: 'SUCCESS' }),
    );
    expect(
      (await get<ListItem[]>('/team-conversations', admin.token)).body.find(each => each.id === conversationId),
    ).toEqual(expect.objectContaining({ unread: 0 }));
  });
});

describe('Messaging → Backoffice', () => {
  it('writes the entry of a message to chosen accounts, found by the broadcast id it answered, the accounts named in its note', async () => {
    const admin = await account(ADMIN);
    const chosen = await account('team-audit-chosen@example.com');

    const sent = await command(
      'POST',
      '/team-messages',
      { audience: { kind: 'accounts', accountIds: [chosen.id] }, text: 'Your listing is back online' },
      admin.token,
    );
    expect(sent.status).toBe('SUCCESS');
    const broadcastId = sent.result!.broadcastId as string;

    const [entry] = await auditEntries(broadcastId, admin.token);
    expect(entry).toEqual(
      expect.objectContaining({
        action: 'accounts-messaged',
        subjectId: broadcastId,
        adminId: admin.id,
        note: `accounts (${chosen.id}): 1 account(s)`,
      }),
    );
  });
});
