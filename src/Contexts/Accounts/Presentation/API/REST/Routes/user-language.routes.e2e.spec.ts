import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The user's language (feature 86). An account has a language, `en` until set; it is given at sign-up or changed by the account,
 * and only the account reads it (GET /accounts/me). Every notice Port Ouvert sends carries it as `lang`, the language of the account the
 * notice is for, as it was when the notice arose: a notice not accepted yet is sent again in the language it was owed in.
 */

type Offer = {
  id: string;
  kind: string;
  accountId: string;
  email: string;
  code: string;
  lang: string;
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

type Settled = { status: string; error?: string; result?: { id: string } };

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

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

/** Signs an account up (with `language` when given) and signs it in. */
async function account(email: string, language?: string): Promise<string> {
  const body = { email, password: 'a-long-password', roles: ['traveller'], ...(language ? { language } : {}) };
  const accepted = await request('POST', '/accounts', body);
  const made = await settled(((await accepted.json()) as { operationId: string }).operationId);
  expect(made.status).toBe('SUCCESS');
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function myLanguage(token: string): Promise<string> {
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { language: string };
  return me.language;
}

/** Waits until the service has answered the notice `id` with `answered`. */
async function untilOffered(id: string, answered: number): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (offers.some(offer => offer.id === id && offer.answered === answered)) return;
    await sleep(25);
  }
  throw new Error(`The notice ${id} was never answered ${answered}`);
}

describe('The user language', () => {
  it('is en until the account sets one, for an account signed up without one', async () => {
    const token = await account('language-default@example.com');

    expect(await myLanguage(token)).toBe('en');
  }, 20_000);

  it('is given at sign-up, answered in lower case with the region in capitals, whatever the case sent', async () => {
    const token = await account('language-signup@example.com', 'EN-gb');

    expect(await myLanguage(token)).toBe('en-GB');
  }, 20_000);

  it('is set by the account at any time, and read back by it', async () => {
    const token = await account('language-set@example.com');

    const set = await command('PUT', '/accounts/me/language', { language: 'ja' }, token);
    expect(set.status).toBe('SUCCESS');
    expect(await myLanguage(token)).toBe('ja');
  }, 20_000);

  it('refuses a tag that is not a language, by its name, and keeps the one it had', async () => {
    const token = await account('language-refused@example.com', 'fr');

    const refusedSet = await command('PUT', '/accounts/me/language', { language: 'english' }, token);
    expect(refusedSet.status).toBe('ERROR');
    expect(refusedSet.error).toBe('MalformedLanguage');
    expect(await myLanguage(token)).toBe('fr');
  }, 20_000);

  it('gives the notice its recipient language, and a notice owed before a change keeps the language it was owed in', async () => {
    const token = await account('language-notice@example.com', 'fr');

    const asked = await command('POST', '/accounts/me/email/verify-request', undefined, token);
    expect(asked.status).toBe('SUCCESS');
    const verificationId = asked.result!.id;

    // The language changes while the notice is owed (the service refuses it at first, so it is offered again).
    await command('PUT', '/accounts/me/language', { language: 'ja' }, token);
    await untilOffered(verificationId, 202);

    const mine = offers.filter(offer => offer.id === verificationId);
    expect(mine.map(offer => offer.answered)).toEqual([503, 202]);
    expect(mine.map(offer => offer.lang)).toEqual(['fr', 'fr']);
  }, 20_000);

  it('gives a notice owed after the change the language the account set', async () => {
    const token = await account('language-later@example.com', 'fr');
    await command('PUT', '/accounts/me/language', { language: 'ja' }, token);

    const asked = await command('POST', '/accounts/me/email/verify-request', undefined, token);
    const verificationId = asked.result!.id;
    await untilOffered(verificationId, 202);

    const mine = offers.filter(offer => offer.id === verificationId);
    expect(mine.map(offer => offer.lang)).toEqual(['ja', 'ja']);
  }, 20_000);
});
