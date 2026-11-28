import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from './createApplication';

/**
 * A new message tells the other side of its conversation, through the outside service at NOTIFY_URL, once per window: the
 * traveller writes and the host is told, the host writes and the traveller is told, and the sender is never told of their own
 * message (docs/adr/0057-a-message-notice-is-owed-once-per-window-and-kept-by-notifications.md).
 */

type Offer = { id: string; kind: string; accountId: string; conversationId: string };

/** The outside service, as a stand-in on this machine: it accepts every notice it is offered, and keeps what it was offered. */
const offers: Offer[] = [];
let service: Server;
let notifyUrl: string;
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
  notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;

  app = await createApplication({ notifyUrl });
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

type Settled = { status: string; result?: { id: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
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

/** Waits until the service has been offered `count` notices about the conversation, and answers them all. */
async function untilOffered(conversationId: string, count: number): Promise<Offer[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = offers.filter(offer => offer.conversationId === conversationId);
    if (mine.length >= count) return mine;
    await sleep(25);
  }
  throw new Error(`The conversation ${conversationId} was never offered ${count} notices`);
}

describe('Messaging → Notifications', () => {
  it('tells the host of a message the traveller wrote, by the conversation Messaging answered, and never the traveller', async () => {
    const host = await account('host-message-notice-1@example.com', ['host']);
    const traveller = await account('traveller-message-notice-1@example.com', ['traveller']);
    const id = await listing(host.token);

    const written = await command(
      'POST',
      '/conversations',
      { listingId: id, text: 'Is parking free?' },
      traveller.token,
    );
    expect(written.status).toBe('SUCCESS');
    const conversationId = written.result!.id;

    const [notice] = await untilOffered(conversationId, 1);
    expect(notice).toEqual({
      id: expect.any(String),
      kind: 'message',
      accountId: host.id,
      conversationId,
      lang: 'en',
    });
    await sleep(200);
    expect(offers.filter(offer => offer.conversationId === conversationId).map(offer => offer.accountId)).toEqual([
      host.id,
    ]);
  }, 20_000);

  it("tells the traveller of the host's reply once per window, not of each message", async () => {
    const host = await account('host-message-notice-2@example.com', ['host']);
    const traveller = await account('traveller-message-notice-2@example.com', ['traveller']);
    const id = await listing(host.token);
    const conversationId = (await command('POST', '/conversations', { listingId: id, text: 'Hello' }, traveller.token))
      .result!.id;
    await untilOffered(conversationId, 1);

    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Welcome' }, host.token);
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Anything else?' }, host.token);
    await sleep(300);

    const mine = offers.filter(offer => offer.conversationId === conversationId);
    expect(mine.filter(offer => offer.accountId === traveller.id)).toHaveLength(0);
    expect(mine.filter(offer => offer.accountId === host.id)).toHaveLength(1);
  }, 20_000);

  it('still tells the host of a message once the host reported it: reporting changes nothing else about the message', async () => {
    const host = await account('host-message-notice-3@example.com', ['host']);
    const traveller = await account('traveller-message-notice-3@example.com', ['traveller']);
    const id = await listing(host.token);
    const conversationId = (await command('POST', '/conversations', { listingId: id, text: 'Pay me' }, traveller.token))
      .result!.id;
    const [notice] = await untilOffered(conversationId, 1);
    expect(notice.accountId).toBe(host.id);

    const read = await request('GET', `/conversations/${conversationId}`, undefined, host.token);
    const messageId = ((await read.json()) as { messages: { id: string }[] }).messages[0].id;
    const reported = await command('POST', `/messages/${messageId}/report`, { reason: 'A scam' }, host.token);
    expect(reported.status).toBe('SUCCESS');

    await sleep(200);
    expect(offers.filter(offer => offer.conversationId === conversationId).map(offer => offer.accountId)).toEqual([
      host.id,
    ]);
  }, 20_000);
});
