import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Akoste's limits over HTTP (ADR 158), on the application as production runs it: a sign-in guessed from one address is answered
 * 429 with Retry-After past ten a minute, whatever the account, and the other routes are not held to it; a provider's webhook is
 * never limited; the MCP endpoint answers with the security headers like the API.
 */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  app = await createApplication({ databaseUrl: await createEphemeralUrl(), rateLimits: true });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

it('answers 429 with Retry-After to the eleventh sign-in of an address in a minute', async () => {
  for (let each = 0; each < 10; each++) {
    const refused = await post(`${api}/accounts/login`, {
      email: `nobody-${each}@example.test`,
      password: 'wrong-guess',
    });
    expect(refused.status).not.toBe(429);
  }
  const limited = await post(`${api}/accounts/login`, { email: 'nobody@example.test', password: 'wrong-guess' });
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await limited.json()).toEqual({ error: 'TooManyRequests', message: expect.any(String) });

  // The other routes count apart: a search is still answered.
  expect((await fetch(`${api}/accommodations?city=Paris`)).status).not.toBe(429);
});

it('never limits the payment provider’s webhook', async () => {
  for (let each = 0; each < 30; each++) {
    const answer = await post(`${api}/payments/webhook`, { type: 'nothing' });
    expect(answer.status).not.toBe(429);
  }
});

it('answers the MCP endpoint with the security headers and the trace', async () => {
  const answer = await fetch(`${app.address}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'x-trace-id': 'mcp-1',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  expect(answer.status).toBe(200);
  expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
  expect(answer.headers.get('x-frame-options')).toBe('DENY');
  expect(answer.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  expect(answer.headers.get('referrer-policy')).toBe('no-referrer');
  expect(answer.headers.get('x-trace-id')).toBe('mcp-1');
  const { result } = (await answer.json()) as { result: { tools: unknown[] } };
  expect(result.tools.length).toBeGreaterThan(100);
});

describe('the counters held against guessing, across a restart (ADR 159)', () => {
  const login = (base: string, email: string, password: string) => post(`${base}/accounts/login`, { email, password });

  it('keeps an address’s sign-ins counted when the server starts again on the same database', async () => {
    const databaseUrl = await createEphemeralUrl();
    const first = await createApplication({ databaseUrl, rateLimits: true });
    await first.start(0);
    try {
      for (let each = 0; each < 10; each++) {
        const refused = await login(`${first.address}/${first.apiPrefix}`, `nobody-${each}@example.test`, 'wrong');
        expect(refused.status).not.toBe(429);
      }
    } finally {
      await first.stop();
    }

    const second = await createApplication({ databaseUrl, rateLimits: true });
    await second.start(0);
    try {
      const limited = await login(`${second.address}/${second.apiPrefix}`, 'nobody@example.test', 'wrong');
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    } finally {
      await second.stop();
    }
  }, 60_000);

  it('keeps an email held back after five wrong passwords when the server starts again', async () => {
    const databaseUrl = await createEphemeralUrl();
    const first = await createApplication({ databaseUrl, rateLimits: false });
    await first.start(0);
    const firstApi = `${first.address}/${first.apiPrefix}`;
    try {
      const signedUp = await post(`${firstApi}/accounts`, {
        email: 'ana@example.test',
        password: 'a-long-password',
        roles: ['traveller'],
      });
      const { operationId } = (await signedUp.json()) as { operationId: string };
      for (let attempt = 0; attempt < 100; attempt++) {
        const { status } = (await (await fetch(`${firstApi}/operations/${operationId}`)).json()) as { status: string };
        if (status === 'SUCCESS') break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      expect((await login(firstApi, 'ana@example.test', 'a-long-password')).status).toBe(200);
      for (let each = 0; each < 5; each++) {
        expect((await login(firstApi, 'ana@example.test', 'not-the-password')).status).toBe(401);
      }
    } finally {
      await first.stop();
    }

    const second = await createApplication({ databaseUrl, rateLimits: false });
    await second.start(0);
    try {
      // The right password is answered as a wrong one: the email waits, whichever instance it asks.
      const held = await login(`${second.address}/${second.apiPrefix}`, 'ana@example.test', 'a-long-password');
      expect(held.status).toBe(401);
    } finally {
      await second.stop();
    }
  }, 60_000);
});
