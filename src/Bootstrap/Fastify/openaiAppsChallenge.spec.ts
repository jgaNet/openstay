import Fastify from 'fastify';

import { OPENAI_APPS_CHALLENGE_PATH, serveOpenAiAppsChallenge } from './openaiAppsChallenge';

describe('the domain verification path of a plugin directory (ADR 109)', () => {
  it('serves the token, as plain text and nothing else', async () => {
    const fastify = Fastify();
    serveOpenAiAppsChallenge(fastify, 'abc-123');
    const response = await fastify.inject({ method: 'GET', url: OPENAI_APPS_CHALLENGE_PATH });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/plain/);
    expect(response.body).toBe('abc-123');
    await fastify.close();
  });

  it('serves nothing without a token: the path answers 404', async () => {
    const fastify = Fastify();
    serveOpenAiAppsChallenge(fastify, undefined);
    expect((await fastify.inject({ method: 'GET', url: OPENAI_APPS_CHALLENGE_PATH })).statusCode).toBe(404);
    await fastify.close();
  });
});
