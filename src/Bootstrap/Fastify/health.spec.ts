import Fastify, { FastifyInstance } from 'fastify';

import { LIVE_PATH, READY_PATH, serveHealth } from './health';

describe('The probes (ADR 200)', () => {
  let fastify: FastifyInstance;
  const state = { stopping: false, reach: (): Promise<unknown> => Promise.resolve() };
  beforeEach(async () => {
    state.stopping = false;
    state.reach = () => Promise.resolve();
    fastify = Fastify();
    serveHealth(fastify, {
      get stopping() {
        return state.stopping;
      },
      reachDatabase: () => state.reach(),
    });
    await fastify.ready();
  });
  afterEach(() => fastify.close());

  const ask = async (url: string) => {
    const response = await fastify.inject({ method: 'GET', url });
    return { status: response.statusCode, body: response.json() as unknown };
  };

  it('says the process is alive and ready while the database answers', async () => {
    expect(await ask(LIVE_PATH)).toEqual({ status: 200, body: { status: 'ok' } });
    expect(await ask(READY_PATH)).toEqual({ status: 200, body: { status: 'ok' } });
  });

  it('says the process is not ready once it stops, and still alive', async () => {
    state.stopping = true;

    expect(await ask(READY_PATH)).toEqual({ status: 503, body: { status: 'unavailable', reason: 'stopping' } });
    expect((await ask(LIVE_PATH)).status).toBe(200);
  });

  it('says the process is not ready while the database refuses, and still alive: a restart would not reach it either', async () => {
    state.reach = () => Promise.reject(new Error('connection refused'));

    expect(await ask(READY_PATH)).toEqual({ status: 503, body: { status: 'unavailable', reason: 'database' } });
    expect((await ask(LIVE_PATH)).status).toBe(200);
  });

  it('says the process is not ready when the database does not answer within two seconds', async () => {
    state.reach = () => new Promise(() => undefined);

    const started = Date.now();
    expect(await ask(READY_PATH)).toEqual({ status: 503, body: { status: 'unavailable', reason: 'database' } });
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
