import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A message is written at Port Ouvert's time, the machine's time plus CLOCK_OFFSET_DAYS days (request 57), whether it starts a
 * conversation or is written in one, and the other side is told of it as before (ADR 57); the instant a conversation is started at
 * is the one Messaging announces to the contexts that count first messages (feature 68).
 */
const OFFSET_DAYS = 10;
const DAY_MS = 86_400_000;

type Offer = { id: string; kind: string; accountId: string; conversationId: string };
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
  app = await createApplication({ notifyUrl, clockOffsetDays: OFFSET_DAYS });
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
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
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

async function untilOffered(conversationId: string): Promise<Offer> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const offer = offers.find(each => each.conversationId === conversationId);
    if (offer) return offer;
    await sleep(25);
  }
  throw new Error(`The conversation ${conversationId} was never offered a notice`);
}

/** Within a minute of the machine's time plus the offset. */
const atOpenStayTime = (instant: string) =>
  Math.abs(new Date(instant).getTime() - (Date.now() + OFFSET_DAYS * DAY_MS)) < 60_000;

describe('Messaging → Notifications', () => {
  it('writes the first message and a reply at Port Ouvert time, and tells the host by the conversation Messaging answered', async () => {
    const host = await account('host-message-clock-1@example.com', ['host']);
    const traveller = await account('traveller-message-clock-1@example.com', ['traveller']);
    const id = await listing(host.token);

    const written = await command(
      'POST',
      '/conversations',
      { listingId: id, text: 'Is parking free?' },
      traveller.token,
    );
    expect(written.status).toBe('SUCCESS');
    const conversationId = written.result!.id;

    const notice = await untilOffered(conversationId);
    expect(notice).toEqual({ id: expect.any(String), kind: 'message', accountId: host.id, conversationId, lang: 'en' });

    const replied = await command('POST', `/conversations/${conversationId}/messages`, { text: 'Yes' }, host.token);
    expect(replied.status).toBe('SUCCESS');

    const read = await request('GET', `/conversations/${conversationId}`, undefined, traveller.token);
    const messages = ((await read.json()) as { messages: { text: string; sentAt: string }[] }).messages;
    expect(messages.map(each => each.text)).toEqual(['Is parking free?', 'Yes']);
    expect(messages.every(each => atOpenStayTime(each.sentAt))).toBe(true);
  }, 20_000);
});
