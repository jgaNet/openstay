import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Payments → Notifications, Accounts → Payments (ADR 156). A host's bank details change only with the account's current password —
 * set directly or applied from a proposal without an approval — and a wrong password counts in the account's sign-in attempts. Every
 * change of IBAN, the first included, is told to the host through the notice service at NOTIFY_URL, once, with the new IBAN's last four
 * characters, whatever the host's preferences say; a change of the holder alone tells nothing.
 */
const GB = 'GB82WEST12345698765432';
const DE = 'DE89370400440532013000';
const PW = 'a-long-password';

type Offer = { id: string; kind: string; accountId?: string; ibanEnding?: string; at?: string; lang?: string };

/** The outside service, as a stand-in on this machine: it accepts every notice. */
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

type Settled = { status: string; error?: string; result?: Record<string, unknown> };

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

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: PW, roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: PW });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

const setDetails = (token: string, iban: string, holder: string, password: string) =>
  command('PUT', '/hosts/me/bank-details', { iban, holder, password }, token);

/** The bank details notices the service received for `accountId`, once `count` of them arrived. */
async function noticesOf(accountId: string, count: number): Promise<Offer[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const mine = offers.filter(offer => offer.kind === 'bank-details-changed' && offer.accountId === accountId);
    if (mine.length >= count) return mine;
    await sleep(25);
  }
  throw new Error(`Fewer than ${count} bank details notices reached ${accountId}`);
}

describe('Bank details are changed with the current password, and every change of IBAN is told to the host (ADR 156)', () => {
  it('refuses a wrong password, sets with the right one, and tells the host of each new IBAN, not of a new holder', async () => {
    const host = await account('host-bank-password-1@example.com', ['host']);
    // A host who turned off every notice they can is still told: a change of IBAN is a security notice.
    expect(
      (
        await request(
          'PUT',
          '/accounts/me/notices',
          { 'booking-confirmed': false, 'booking-requested': false, message: false },
          host.token,
        )
      ).status,
    ).toBe(200);

    expect(await setDetails(host.token, GB, 'Ana', 'not-the-password')).toMatchObject({
      status: 'ERROR',
      error: 'WrongPassword',
    });
    expect((await request('GET', '/hosts/me/bank-details', undefined, host.token)).status).toBe(404);

    expect((await setDetails(host.token, GB, 'Ana', PW)).status).toBe('SUCCESS');
    const [first] = await noticesOf(host.id, 1);
    expect(first).toEqual({
      id: expect.stringMatching(/^bank-details-/),
      kind: 'bank-details-changed',
      accountId: host.id,
      ibanEnding: '5432',
      at: expect.any(String),
      lang: 'en',
    });

    // The holder alone moves no money: nothing is told. Another IBAN is told, under another id.
    expect((await setDetails(host.token, GB, 'Ana H.', PW)).status).toBe('SUCCESS');
    expect((await setDetails(host.token, DE, 'Ana H.', PW)).status).toBe('SUCCESS');
    const both = await noticesOf(host.id, 2);
    expect(both[1]).toMatchObject({ kind: 'bank-details-changed', ibanEnding: '3000' });
    expect(both[1].id).not.toBe(both[0].id);
    await sleep(300);
    expect(
      offers
        .filter(offer => offer.kind === 'bank-details-changed' && offer.accountId === host.id)
        .map(o => o.ibanEnding),
    ).toEqual(['5432', '3000']);
  }, 30_000);

  it('applies a proposal without an approval only with the password, and tells the host of the new IBAN', async () => {
    const host = await account('host-bank-password-2@example.com', ['host']);
    const proposalId = (
      await command('POST', '/hosts/me/bank-details/proposals', { iban: DE, holder: 'Ana' }, host.token)
    ).result!.id as string;
    const apply = (password: string) =>
      command('POST', `/hosts/me/bank-details/proposals/${proposalId}/apply`, { password }, host.token);

    expect(await apply('not-the-password')).toMatchObject({ status: 'ERROR', error: 'WrongPassword' });
    expect((await apply(PW)).status).toBe('SUCCESS');
    expect(await (await request('GET', '/hosts/me/bank-details', undefined, host.token)).json()).toMatchObject({
      iban: DE,
    });
    expect((await noticesOf(host.id, 1))[0]).toMatchObject({ ibanEnding: '3000' });
  }, 30_000);

  it('counts a wrong password in the sign-in attempts: guessing it here is held back as guessing it at the sign-in is', async () => {
    const email = 'host-bank-password-3@example.com';
    const host = await account(email, ['host']);
    for (let i = 0; i < 5; i++) {
      expect(await setDetails(host.token, GB, 'Ana', `wrong-${i}`)).toMatchObject({ error: 'WrongPassword' });
    }
    // Past the attempts, even the right password confirms nothing here, and the sign-in is held back too.
    expect(await setDetails(host.token, GB, 'Ana', PW)).toMatchObject({ error: 'WrongPassword' });
    expect((await request('POST', '/accounts/login', { email, password: PW })).status).not.toBe(200);
  }, 30_000);
});
