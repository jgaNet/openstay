import { Auth0ProviderGrants } from './Auth0ProviderGrants';

/**
 * The best-effort delete at Auth0 (ADR 104): a Management API token is asked for once with the client credentials, the
 * person's grants to the client are listed and each deleted; another issuer is left alone; a refusal of Auth0's is thrown,
 * for the policy to log.
 */
type Call = { url: string; method: string; body?: unknown };

function tenant(answers: Record<string, { status: number; body?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers[`${method} ${url}`] ?? { status: 404 };
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const DOMAIN = 'tenant.eu.auth0.com';
const API = `https://${DOMAIN}/api/v2`;
const TOKEN = { status: 200, body: { access_token: 'mgmt-token', expires_in: 3600 } };

describe('Auth0ProviderGrants', () => {
  it('asks for a Management API token once, lists the person’s grants to the client and deletes each', async () => {
    const { calls, fetchImpl } = tenant({
      [`POST https://${DOMAIN}/oauth/token`]: TOKEN,
      [`GET ${API}/grants?user_id=auth0%7Cana&client_id=assistant-1`]: {
        status: 200,
        body: [{ id: 'g1' }, { id: 'g2' }],
      },
      [`DELETE ${API}/grants/g1`]: { status: 204 },
      [`DELETE ${API}/grants/g2`]: { status: 204 },
    });
    const grants = new Auth0ProviderGrants(DOMAIN, 'm2m', 'secret', fetchImpl);

    await grants.revoke(`https://${DOMAIN}/`, 'auth0|ana', 'assistant-1');
    await grants.revoke(`https://${DOMAIN}/`, 'auth0|ana', 'assistant-1');

    expect(calls[0]).toMatchObject({
      method: 'POST',
      body: { grant_type: 'client_credentials', client_id: 'm2m', client_secret: 'secret', audience: `${API}/` },
    });
    expect(calls.filter(call => call.method === 'POST')).toHaveLength(1);
    expect(calls.filter(call => call.method === 'DELETE').map(call => call.url)).toEqual([
      `${API}/grants/g1`,
      `${API}/grants/g2`,
      `${API}/grants/g1`,
      `${API}/grants/g2`,
    ]);
  });

  it('leaves another issuer alone, and throws what Auth0 refuses', async () => {
    const { calls, fetchImpl } = tenant({ [`POST https://${DOMAIN}/oauth/token`]: { status: 401 } });
    const grants = new Auth0ProviderGrants(DOMAIN, 'm2m', 'secret', fetchImpl);

    await grants.revoke('https://other.example/', 'auth0|ana', 'assistant-1');
    expect(calls).toEqual([]);

    await expect(grants.revoke(`https://${DOMAIN}/`, 'auth0|ana', 'assistant-1')).rejects.toThrow(/401/);
  });
});
