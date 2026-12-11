import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Accounts → Notifications (request 76). A signed-in account asks for a code to verify its email; the code is made by Accounts,
 * and Notifications sends it to the account's address through the notice service at NOTIFY_URL, as a security notice that is
 * sent whatever the account's preferences say. The notice carries the id the Accounts side answered for the request, so the
 * service receives it under that id, refused once and then accepted, with the same code each time.
 */

type Offer = {
  id: string;
  kind: string;
  accountId: string;
  email?: string;
  code?: string;
  on?: string;
  lang?: string;
  answered: number;
};

/** The outside service, as a stand-in on this machine: it answers 503 to the first offer of each notice and 202 after. */
const offers: Offer[] = [];
const refused = new Set<string>();
let service: Server;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  service = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => (body += chunk));
    request.on('end', () => {
      const notice = JSON.parse(body) as Omit<Offer, 'answered'>;
      const answered = refused.has(notice.id) ? 202 : 503;
      refused.add(notice.id);
      offers.push({ ...notice, answered });
      response.writeHead(answered).end();
    });
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  const notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;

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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** Waits until the service has answered the notice `id` with `answered`. */
async function untilOffered(id: string, answered: number): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (offers.some(offer => offer.id === id && offer.answered === answered)) return;
    await sleep(25);
  }
  throw new Error(`The notice ${id} was never answered ${answered}`);
}

describe('Accounts → Notifications', () => {
  it('sends the code the account asked for under the id it was answered, though its notices are all turned off', async () => {
    const token = await account('owner-verify@example.com', ['traveller']);
    const off = await request(
      'PUT',
      '/accounts/me/notices',
      { 'booking-confirmed': false, 'booking-requested': false, message: false },
      token,
    );
    expect(off.status).toBe(200);

    const asked = await command('POST', '/accounts/me/email/verify-request', undefined, token);
    expect(asked.status).toBe('SUCCESS');
    const verificationId = asked.result!.id;

    await untilOffered(verificationId, 202);

    const mine = offers.filter(offer => offer.id === verificationId);
    expect(mine.map(offer => offer.answered)).toEqual([503, 202]);
    expect(mine[0]).toEqual({
      id: verificationId,
      kind: 'email-verification',
      accountId: expect.any(String),
      email: 'owner-verify@example.com',
      code: expect.stringMatching(/^\d{6}$/),
      lang: 'en',
      answered: 503,
    });
    expect(mine[1].code).toEqual(mine[0].code);
  }, 20_000);

  it('sends the welcome email once the email is verified, and once only, as the passport is stamped (ADR 145)', async () => {
    const token = await account('owner-welcome@example.com', ['traveller']);
    const asked = await command('POST', '/accounts/me/email/verify-request', undefined, token);
    await untilOffered(asked.result!.id, 202);
    const code = offers.find(offer => offer.id === asked.result!.id)!.code;

    const passport = async () =>
      (await (await request('GET', '/accounts/me/passport', undefined, token)).json()) as {
        accountId: string;
        welcome: unknown;
      };
    // Not before the email is verified: no stamp, and no welcome email.
    const before = await passport();
    expect(before.welcome).toBeNull();
    expect(offers.some(offer => offer.kind === 'welcome' && offer.accountId === before.accountId)).toBe(false);

    expect((await command('POST', '/accounts/me/email/verify', { code }, token)).status).toBe('SUCCESS');
    const { accountId, welcome } = await passport();
    const today = new Date().toISOString().slice(0, 10);
    expect(welcome).toEqual({ on: today });

    let welcomed: Offer[] = [];
    for (let attempt = 0; attempt < 400 && !welcomed.some(offer => offer.answered === 202); attempt++) {
      await sleep(25);
      welcomed = offers.filter(offer => offer.kind === 'welcome' && offer.accountId === accountId);
    }
    expect(welcomed.map(offer => offer.answered)).toEqual([503, 202]);
    expect(welcomed[0]).toEqual({
      id: expect.any(String),
      kind: 'welcome',
      accountId,
      on: today,
      lang: 'en',
      answered: 503,
    });
    expect(welcomed[1].id).toBe(welcomed[0].id);
  }, 20_000);
});
