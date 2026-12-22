import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';
import { sendToStripe, sentHoursAgo } from '@Bootstrap/Fastify/providerRequests.testing';

/**
 * The requests to the provider with no certain answer, for an administrator (ADR 206): listed the oldest first, those past 23 hours
 * held; a held one released after the administrator saw at the provider that it did nothing. Nobody else reads or releases them.
 */
const ADMIN = 'provider-requests-admin@example.com';

let administrators: ReturnType<typeof administratorSignUp>;
let databaseUrl: string;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({ databaseUrl: (databaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, token?: string) =>
  fetch(`${api}${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });

/** Waits for the operation to end: an account signed up is answered 202, and made once its operation ends. */
async function settled(operationId: string): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as { status?: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(email: string): Promise<string> {
  const signedUp = await fetch(`${api}/accounts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: administrators.address(email), password: 'a-long-password', roles: ['traveller'] }),
  });
  await settled(((await signedUp.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await fetch(`${api}/accounts/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'a-long-password' }),
  });
  return ((await login.json()) as { token: string }).token;
}

describe('The requests to the provider with no certain answer (ADR 206)', () => {
  it('lists them for an administrator, holds those past 23 hours, and releases a held one once', async () => {
    const admin = await account(ADMIN);
    const visitor = await account('provider-requests-visitor@example.com');

    // A refund Stripe answered 500, first sent 30 hours ago; another answered 500 just now.
    expect(await sendToStripe(databaseUrl, 'refund:held', 'server error')).toBe('sent');
    await sentHoursAgo(databaseUrl, 'refund:held', 30);
    expect(await sendToStripe(databaseUrl, 'refund:held', 'server error')).toBe('held');
    expect(await sendToStripe(databaseUrl, 'refund:recent', 'server error')).toBe('sent');
    // A request Stripe answered is never listed.
    expect(await sendToStripe(databaseUrl, 'refund:done', 'succeeded')).toBe('sent');

    // Who: nobody signed in, then anyone but an administrator, is refused at once.
    expect((await request('GET', '/admin/provider-requests')).status).toBe(401);
    expect((await request('GET', '/admin/provider-requests', visitor)).status).toBe(403);
    expect((await request('POST', '/admin/provider-requests/refund:held/release', visitor)).status).toBe(403);

    const listed = await request('GET', '/admin/provider-requests', admin);
    expect(listed.status).toBe(200);
    const { requests } = (await listed.json()) as { requests: { key: string; held: boolean; outcome: string }[] };
    expect(requests.map(({ key, held, outcome }) => ({ key, held, outcome }))).toEqual([
      { key: 'refund:held', held: true, outcome: 'held' },
      { key: 'refund:recent', held: false, outcome: 'ambiguous' },
    ]);

    // A request still asked under its key is not released; one under no key is not found.
    const recent = await request('POST', '/admin/provider-requests/refund:recent/release', admin);
    expect(recent.status).toBe(422);
    expect(await recent.json()).toMatchObject({ error: 'ProviderRequestNotHeld' });
    expect((await request('POST', '/admin/provider-requests/nothing/release', admin)).status).toBe(404);

    const released = await request(
      'POST',
      `/admin/provider-requests/${encodeURIComponent('refund:held')}/release`,
      admin,
    );
    expect(released.status).toBe(200);
    expect(await released.json()).toEqual({ key: 'refund:held', released: true });
    expect(await sendToStripe(databaseUrl, 'refund:held', 'succeeded')).toBe('sent');
    expect((await request('POST', '/admin/provider-requests/refund:held/release', admin)).status).toBe(422);
  });
});
