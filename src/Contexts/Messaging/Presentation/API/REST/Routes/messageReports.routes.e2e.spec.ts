import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A message is reported by someone on the other side of its conversation, once, and is left out of what the reporter reads and of
 * what is unread for them; everyone else still reads it (feature 56, ADR 58).
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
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

type Settled = { status: string; result?: { id: string }; error?: { type: string } };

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
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string, publish = true): Promise<string> {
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
  if (publish) await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  return (await command('POST', '/bookings', { quoteId }, token)).result!.id;
}

const write = (token: string, listingId: string, text: string, bookingId?: string) =>
  command('POST', '/conversations', { listingId, text, ...(bookingId ? { bookingId } : {}) }, token);

type Conversation = {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  bookingId: string | null;
  messages: { id: string; senderId: string; text: string; sentAt: string; masked: boolean }[];
};

const read = async (id: string, token?: string) => {
  const response = await request('GET', `/conversations/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Conversation };
};

const mine = async (token: string) =>
  (await (await request('GET', '/conversations/mine', undefined, token)).json()) as {
    id: string;
    listingId: string;
    travellerId: string;
    hostId: string;
    lastMessageAt: string;
  }[];

const report = (id: string, reason: unknown, token: string) =>
  command('POST', `/messages/${id}/report`, { reason }, token);

describe('Reporting a message', () => {
  async function scene(n: number) {
    const host = await account(`rep-host-${n}@example.com`, ['host']);
    const traveller = await account(`rep-traveller-${n}@example.com`, ['traveller']);
    const listingId = await listing(host.token);
    const conversationId = (await write(traveller.token, listingId, 'Send money to me')).result!.id;
    await command('POST', `/conversations/${conversationId}/messages`, { text: 'Welcome' }, host.token);
    const { body } = await read(conversationId, host.token);
    return { host, traveller, conversationId, fromTraveller: body.messages[0].id, fromHost: body.messages[1].id };
  }

  it('hides the message from its reporter at once, and from their unread count, and from nobody else', async () => {
    const { host, traveller, conversationId, fromTraveller, fromHost } = await scene(1);
    const unread = async (token: string) =>
      ((await (await request('GET', '/conversations/unread', undefined, token)).json()) as { total: number }).total;
    expect(await unread(host.token)).toBe(1);

    const reported = await report(fromTraveller, 'A scam', host.token);
    expect(reported.status).toBe('SUCCESS');
    expect(reported.result!.id).toEqual(expect.any(String));

    expect((await read(conversationId, host.token)).body.messages.map(m => m.id)).toEqual([fromHost]);
    expect(await unread(host.token)).toBe(0);
    expect((await read(conversationId, traveller.token)).body.messages.map(m => m.id)).toEqual([
      fromTraveller,
      fromHost,
    ]);
    expect(await unread(traveller.token)).toBe(1);
  });

  it('is refused for a second report, for your own message, for a reason out of bounds and for a message not read', async () => {
    const { host, traveller, fromTraveller, fromHost } = await scene(2);
    const stranger = await account('rep-stranger-2@example.com', ['traveller']);

    expect((await report(fromTraveller, 'Abusive', host.token)).status).toBe('SUCCESS');
    expect((await report(fromTraveller, 'Abusive', host.token)).error?.type).toBe('MessageAlreadyReported');
    expect((await report(fromTraveller, 'Mine', traveller.token)).error?.type).toBe('CannotReportThisMessage');
    expect((await report(fromHost, 'Same side', host.token)).error?.type).toBe('CannotReportThisMessage');
    expect((await report(fromHost, '', traveller.token)).error?.type).toBe('InvalidReportReason');
    expect((await report(fromHost, 'a'.repeat(501), traveller.token)).error?.type).toBe('InvalidReportReason');
    expect((await report(fromHost, 'x', stranger.token)).status).toBe('ERROR');
    expect((await report('no-such-message', 'x', traveller.token)).status).toBe('ERROR');
    expect((await request('POST', `/messages/${fromHost}/report`, {}, traveller.token)).status).toBe(400);
    expect((await report(fromHost, 'Rude', traveller.token)).status).toBe('SUCCESS');
  });
});
