import { EventEmitter } from 'events';
import { FastifyInstance } from 'fastify';

import { Role } from '@SharedKernel/Domain';
import { Logger } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { acceptedTraceId, FastifyApplication, RateLimits } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * What the transport answers whatever the route (ADR 158): the security headers on every answer, a trace the request brings
 * kept only when it is one, a server failure answered without what failed, and the limits answered 429 with Retry-After.
 */
const errors: unknown[] = [];
const logger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
  error: (...args: unknown[]) => void errors.push(args),
};

const limits: RateLimits = {
  windowMs: 60_000,
  limitOf: request => {
    if (request.url.startsWith('/v1/webhook')) return undefined;
    if (request.url.startsWith('/v1/sign-in')) return { bucket: 'sign-in', max: 3 };
    if (request.url.startsWith('/v1/mine')) return { bucket: 'mine', max: 2, byAccount: true };
    return { bucket: 'default', max: 1000 };
  },
};

function build(options: { trustProxy?: number | string } = {}): FastifyApplication {
  const app = new FastifyApplication({
    logger,
    apiPrefix: 'v1',
    rateLimits: limits,
    ...options,
    // A bearer token is the caller's id, for the test.
    authenticate: async request => {
      const token = request.headers.authorization?.replace('Bearer ', '');
      if (token) request.auth = { subjectId: token, role: Role.USER };
    },
  });
  app.setEventBus(new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }));
  app.registerRoutes(
    '/',
    (fastify: FastifyInstance, _: unknown, done: () => void) => {
      fastify.get('/ok', async request => ({ traceId: request.executionContext.traceId, ip: request.ip }));
      fastify.get('/boom', async () => {
        throw new Error('<script>secret: the database password is hunter2</script>');
      });
      fastify.get<{ Querystring: { q: string } }>('/echo-refusal', async request => {
        throw Object.assign(new Error(`Unknown value ${request.query.q}`), { statusCode: 400 });
      });
      fastify.post('/sign-in', async () => ({ ok: true }));
      fastify.post('/webhook', async () => ({ ok: true }));
      fastify.get('/mine', async () => ({ ok: true }));
      fastify.post('/shape', { schema: { body: { type: 'object', required: ['name'] } } }, async () => ({ ok: true }));
      done();
    },
    {},
  );
  return app;
}

/** A request over the network, as a client sends it; `body` is sent as JSON. */
async function call(
  app: FastifyApplication,
  method: string,
  url: string,
  { headers = {}, body }: { headers?: Record<string, string>; body?: unknown } = {},
) {
  const response = await fetch(`${app.address}${url}`, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    body: text,
    json: () => JSON.parse(text),
  };
}

async function started(app: FastifyApplication): Promise<FastifyApplication> {
  await app.startModules();
  await app.start(0);
  return app;
}

describe('the trace a request brings', () => {
  it.each([
    ['a UUID', '3f2b8f0e-8a5b-4c8e-9d3c-2b1a0f9e8d7c', true],
    ['letters, digits and dashes', 'abc-DEF-123', true],
    ['64 characters', 'a'.repeat(64), true],
    ['65 characters', 'a'.repeat(65), false],
    ['a newline', 'abc\nx-forged: 1', false],
    ['spaces and markup', '<b>trace</b>', false],
    ['nothing', '', false],
    ['an array', ['a', 'b'], false],
  ])('%s is kept: %s', (_, header, kept) => {
    expect(acceptedTraceId(header)).toBe(kept ? header : undefined);
  });
});

describe('every answer of the transport', () => {
  let app: FastifyApplication;
  beforeAll(async () => {
    app = await started(build());
  });
  afterAll(() => app.stop());

  it('carries the security headers, a success and a refusal alike', async () => {
    for (const url of ['/v1/ok', '/v1/nowhere', '/v1/boom']) {
      const answer = await call(app, 'GET', url);
      expect(answer.headers['x-content-type-options']).toBe('nosniff');
      expect(answer.headers['referrer-policy']).toBe('no-referrer');
      expect(answer.headers['x-frame-options']).toBe('DENY');
      expect(answer.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    }
  });

  it('keeps a trace that is one, and gives its own in place of any other', async () => {
    const kept = await call(app, 'GET', '/v1/ok', { headers: { 'x-trace-id': 'trace-42' } });
    expect(kept.headers['x-trace-id']).toBe('trace-42');
    expect(kept.json().traceId).toBe('trace-42');

    const forged = await call(app, 'GET', '/v1/ok', { headers: { 'x-trace-id': 'trace with spaces' } });
    expect(forged.headers['x-trace-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(forged.json().traceId).toBe(forged.headers['x-trace-id']);
  });

  it('answers a failure of the server without what failed, with its trace, and logs it', async () => {
    errors.length = 0;
    const answer = await call(app, 'GET', '/v1/boom', { headers: { 'x-trace-id': 'trace-boom' } });
    expect(answer.statusCode).toBe(500);
    expect(answer.json()).toEqual({
      error: 'InternalServerError',
      message: 'The server failed to answer this request',
      traceId: 'trace-boom',
    });
    expect(answer.body).not.toContain('hunter2');
    expect(errors).toHaveLength(1);
  });

  it('answers the same failure to HTMX as a fragment that carries no markup of the error', async () => {
    const answer = await call(app, 'GET', '/v1/boom', { headers: { 'hx-request': 'true' } });
    expect(answer.statusCode).toBe(500);
    expect(answer.headers['content-type']).toContain('text/html');
    expect(answer.body).not.toContain('hunter2');
    expect(answer.body).not.toContain('<script>');
  });

  it('escapes what a refusal writes into an HTMX fragment', async () => {
    const answer = await call(app, 'GET', `/v1/echo-refusal?q=${encodeURIComponent('<img src=x onerror=alert(1)>')}`, {
      headers: { 'hx-request': 'true' },
    });
    expect(answer.statusCode).toBe(400);
    expect(answer.body).toBe('<div>Unknown value &lt;img src=x onerror=alert(1)&gt;</div>');
  });

  it('keeps the shape of a 400 for a JSON client', async () => {
    const answer = await call(app, 'POST', '/v1/shape', { body: {} });
    expect(answer.statusCode).toBe(400);
    expect(answer.json().message).toContain('name');
  });
});

describe('the limits', () => {
  let app: FastifyApplication;
  beforeEach(async () => {
    // The ingress in front is believed, so that each test names the client's address in X-Forwarded-For.
    app = await started(build({ trustProxy: 1 }));
  });
  afterEach(() => app.stop());

  it('answer 429 with Retry-After once an address passes its limit, and count each address apart', async () => {
    const signIn = (ip: string) => call(app, 'POST', '/v1/sign-in', { headers: { 'x-forwarded-for': ip } });
    for (let each = 0; each < 3; each++) expect((await signIn('10.0.0.1')).statusCode).toBe(200);
    const limited = await signIn('10.0.0.1');
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: 'TooManyRequests', message: expect.stringContaining('Too many requests') });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.headers['x-content-type-options']).toBe('nosniff');
    expect((await signIn('10.0.0.2')).statusCode).toBe(200);
  });

  it('count a signed-in caller by account, wherever they call from', async () => {
    const mine = (token: string, ip: string) =>
      call(app, 'GET', '/v1/mine', { headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': ip } });
    expect((await mine('alice', '10.0.0.1')).statusCode).toBe(200);
    expect((await mine('alice', '10.0.0.2')).statusCode).toBe(200);
    expect((await mine('alice', '10.0.0.3')).statusCode).toBe(429);
    expect((await mine('bob', '10.0.0.3')).statusCode).toBe(200);
  });

  it('leave a request the policy does not limit alone', async () => {
    for (let each = 0; each < 20; each++) expect((await call(app, 'POST', '/v1/webhook')).statusCode).toBe(200);
  });

  it('read the client address from X-Forwarded-For only behind a proxy the server believes', async () => {
    const forwarded = { headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.9' } };
    // One hop believed: the address the ingress saw, never what the client wrote before it.
    expect((await call(app, 'GET', '/v1/ok', forwarded)).json().ip).toBe('203.0.113.9');

    const direct = await started(build());
    expect((await call(direct, 'GET', '/v1/ok', forwarded)).json().ip).toBe('127.0.0.1');
    await direct.stop();
  });
});
