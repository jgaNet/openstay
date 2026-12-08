import Fastify from 'fastify';

import { OPENAI_APPS_CHALLENGE_PATH, serveOpenAiAppsChallenge } from './openaiAppsChallenge';

/**
 * The path asked over HTTP, on a port of its own, as the rest of the suite does: `fastify.inject` loads an ES module (cookie)
 * that Jest loads only from Node 24.9 on.
 */
async function ask(token: string | undefined) {
  const fastify = Fastify();
  serveOpenAiAppsChallenge(fastify, token);
  const address = await fastify.listen({ port: 0, host: '127.0.0.1' });
  try {
    const response = await fetch(address + OPENAI_APPS_CHALLENGE_PATH);
    return { status: response.status, type: response.headers.get('content-type') ?? '', body: await response.text() };
  } finally {
    await fastify.close();
  }
}

describe('the domain verification path of a plugin directory (ADR 113)', () => {
  it('serves the token, as plain text and nothing else', async () => {
    const response = await ask('abc-123');
    expect(response.status).toBe(200);
    expect(response.type).toMatch(/^text\/plain/);
    expect(response.body).toBe('abc-123');
  });

  it('serves nothing without a token: the path answers 404', async () => {
    expect((await ask(undefined)).status).toBe(404);
  });
});
