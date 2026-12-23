import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Client as PgClient } from 'pg';
import { CryptoKey, decodeJwt, decodeProtectedHeader, exportJWK, generateKeyPair, JWK, SignJWT } from 'jose';

import { Logger } from '@Architecture/Application';
import { GuardedFetch } from '@Architecture/Infrastructure/Http/GuardedFetch';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { Rfc6238TwoFactorCodes } from '@Contexts/Accounts/Infrastructure/Rfc6238TwoFactorCodes';
import { stepAt } from '@Contexts/Accounts/Domain/Account/TwoFactor';
import { administratorSignUp } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * Akoste's own authorization server (ADR 137), driven as an MCP client drives it: discovery from the resource's metadata,
 * a client registered by its metadata document or by DCR, the authorization code with PKCE, the sign-in with the account's
 * password and second factor on Akoste's page, the consent made the delegation, the token for the MCP resource, a call to a
 * tool with it, the refresh and its rotation, the revocation from the account, and a token the account has moved on from.
 */
const RESOURCE = 'https://api.akoste.example/mcp';
const REDIRECT = 'https://assistant.example/callback';
const DOCUMENT_CLIENT = 'https://assistant.example/oauth/client.json';
const SCOPE = 'profile:read booking:read';
const PASSWORD = 'a-long-password';
const ADMIN = 'oauth-admin@example.com';

/** The network a client's metadata document is fetched from: the one document this suite publishes. */
/** A client that authenticates with assertions signed by the key it publishes, as ChatGPT's document declares it. */
const SIGNED_CLIENT = 'https://assistant.example/oauth/signed-client.json';
const SIGNED_JWKS = 'https://assistant.example/oauth/jwks.json';
let signedClientKey: { privateKey: CryptoKey; publicJwk: JWK };

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

/** Every address the server asked the network for, through the guarded fetch (ADR 157). */
const asked: string[] = [];
const documents = async (url: string | URL | Request) => {
  asked.push(String(url));
  if (String(url) === SIGNED_CLIENT) {
    return json({
      client_id: SIGNED_CLIENT,
      client_uri: 'https://assistant.example/',
      redirect_uris: [REDIRECT],
      client_name: 'Signed Assistant',
      token_endpoint_auth_method: 'private_key_jwt',
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
      response_types: ['code'],
      token_endpoint_auth_signing_alg: 'RS256',
      jwks_uri: SIGNED_JWKS,
    });
  }
  if (String(url) === SIGNED_JWKS) return json({ keys: [signedClientKey.publicJwk] });
  if (String(url) !== DOCUMENT_CLIENT) return new Response('not found', { status: 404 });
  return new Response(
    JSON.stringify({
      client_id: DOCUMENT_CLIENT,
      client_name: 'Doc Assistant',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};

/** What the server logs, kept: a refusal's reason is read from here, as from production's logs. */
const warnings: { message: string; meta?: Record<string, unknown> }[] = [];
const logger: Logger = {
  info: () => undefined,
  debug: () => undefined,
  error: () => undefined,
  warn: (message, meta) => void warnings.push({ message, meta }),
};

let app: FastifyApplication;
let origin: string;
let api: string;

/** The suite's own database, so that a test can end the sign-in session an assistant was connected in. */
const SERVER = new URL(
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
);
const DATABASE = `akoste_test_${randomUUID().replaceAll('-', '')}`;
const databaseUrl = Object.assign(new URL(SERVER), { pathname: `/${DATABASE}` }).toString();
async function onDatabase<T>(url: string, run: (client: PgClient) => Promise<T>): Promise<T> {
  const client = new PgClient({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  await onDatabase(SERVER.toString(), client => client.query(`CREATE DATABASE "${DATABASE}"`));
  const { privateKey } = await generateKeyPair('ES256', { extractable: true });
  const jwk = { ...(await exportJWK(privateKey)), kid: 'suite-key' };
  const signing = await generateKeyPair('RS256', { extractable: true });
  signedClientKey = {
    privateKey: signing.privateKey,
    publicJwk: { ...(await exportJWK(signing.publicKey)), kid: 'assistant-key', alg: 'RS256', use: 'sig' },
  };
  app = await createApplication({
    databaseUrl,
    oauthIssuer: () => app.address,
    oauthSigningKeys: JSON.stringify({ keys: [jwk] }),
    mcpResource: RESOURCE,
    mcpAuthorizationServer: 'akoste',
    // The suite's documents behind the guarded fetch the server uses (ADR 157): assistant.example is public, inside.example is not.
    oauthFetch: new GuardedFetch({
      fetch: documents as typeof fetch,
      resolve: async hostname => (hostname === 'inside.example' ? ['10.0.0.7'] : ['93.184.216.34']),
    }).asFetch(),
    logger,
    adminEmails: ADMIN,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  origin = app.address;
  api = `${origin}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await onDatabase(SERVER.toString(), client => client.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`));
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: unknown }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(email: string): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: PASSWORD,
    roles: ['traveller'],
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const { token } = (await (await request('POST', '/accounts/login', { email, password: PASSWORD })).json()) as {
    token: string;
  };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

const totp = new Rfc6238TwoFactorCodes();
async function withSecondFactor(token: string): Promise<string> {
  const { secret } = (await (await request('POST', '/accounts/me/2fa', undefined, token)).json()) as { secret: string };
  const confirmed = await request(
    'POST',
    '/accounts/me/2fa/confirm',
    { code: totp.codeAt(secret, stepAt(new Date())) },
    token,
  );
  expect(confirmed.status).toBe(200);
  return secret;
}

/** A browser's cookies for the issuer, by name: enough for one flow at a time. */
class Browser {
  readonly #cookies = new Map<string, string>();

  async go(url: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(new URL(url, origin), {
      ...init,
      redirect: 'manual',
      headers: { ...(init.headers as Record<string, string>), cookie: this.cookieHeader(), 'accept-language': 'fr' },
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const [name, ...value] = pair.split('=');
      const expired = attributes.some(a => /max-age=0|expires=thu, 01 jan 1970/i.test(a.trim()));
      if (expired) this.#cookies.delete(name.trim());
      else this.#cookies.set(name.trim(), value.join('='));
    }
    return response;
  }

  post(url: string, form: Record<string, string>): Promise<Response> {
    return this.go(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
  }

  private cookieHeader(): string {
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
}

const location = (response: Response) => {
  expect([302, 303]).toContain(response.status);
  return response.headers.get('location')!;
};
const csrfIn = (html: string) => /name="csrf" value="([^"]+)"/.exec(html)![1];
const formAction = (html: string, kind: string) => new RegExp(`action="([^"]+/${kind})"`).exec(html)![1];

interface Flow {
  browser: Browser;
  verifier: string;
  state: string;
  /** The page of the interaction the authorization opened, read. */
  page: Response;
  html: string;
}

async function startAuthorization(
  clientId: string,
  { scope = SCOPE, resource = RESOURCE } = {},
): Promise<Flow | Response> {
  const browser = new Browser();
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(8).toString('hex');
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope,
    resource,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  const opened = await browser.go(`/oauth/authorize?${query}`);
  if (![302, 303].includes(opened.status) || !opened.headers.get('location')!.startsWith('/oauth/interaction/')) {
    return opened;
  }
  const page = await browser.go(location(opened));
  return { browser, verifier, state, page, html: await page.text() };
}

/** Follows the redirects after an interaction until the next page of Akoste's, or the client's redirect. */
async function follow(
  browser: Browser,
  response: Response,
): Promise<{ redirect?: URL; page?: Response; html?: string }> {
  let current = response;
  for (let hops = 0; hops < 5; hops++) {
    const next = location(current);
    if (next.startsWith(REDIRECT)) return { redirect: new URL(next) };
    current = await browser.go(next);
    if (current.status === 200) return { page: current, html: await current.text() };
  }
  throw new Error('Too many redirects');
}

async function signIn(flow: Flow, email: string, extra: Record<string, string> = {}) {
  return flow.browser.post(formAction(flow.html, 'login'), {
    csrf: csrfIn(flow.html),
    email,
    password: PASSWORD,
    ...extra,
  });
}

async function consent(browser: Browser, html: string): Promise<URL> {
  const allowed = await browser.post(formAction(html, 'consent'), { csrf: csrfIn(html) });
  const { redirect } = await follow(browser, allowed);
  return redirect!;
}

async function tokenFor(
  clientId: string,
  redirect: URL,
  verifier: string,
  authentication: Record<string, string> = {},
  headers: Record<string, string> = {},
) {
  const response = await fetch(`${origin}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: redirect.searchParams.get('code')!,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE,
      ...authentication,
    }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, string> };
}

/** The assertion a client signs with its own key to authenticate at the token endpoint (RFC 7523, `private_key_jwt`). */
const clientAssertion = async (clientId: string) => ({
  client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
  client_assertion: await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'assistant-key' })
    .setIssuer(clientId)
    .setSubject(clientId)
    .setAudience(origin)
    .setJti(randomBytes(16).toString('hex'))
    .setIssuedAt()
    .setExpirationTime('2m')
    .sign(signedClientKey.privateKey),
});

const refresh = async (clientId: string, refreshToken: string) => {
  const response = await fetch(`${origin}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      resource: RESOURCE,
    }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, string> };
};

/** The whole flow for an account without the second factor: the tokens, from authorization to code exchange. */
async function connectAssistant(clientId: string, email: string) {
  const flow = (await startAuthorization(clientId)) as Flow;
  const { html } = await follow(flow.browser, await signIn(flow, email));
  const redirect = await consent(flow.browser, html!);
  return tokenFor(clientId, redirect, flow.verifier);
}

async function register(metadata: Record<string, unknown>) {
  const response = await fetch(`${origin}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  return { status: response.status, body: (await response.json()) as Record<string, string> };
}

const publicClient = (name: string) =>
  register({
    client_name: name,
    redirect_uris: [REDIRECT],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }).then(({ body }) => body.client_id);

async function callTool(accessToken: string, name: string) {
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
  });
  const client = new Client({ name: 'akoste-oauth-suite', version: 'test' });
  await client.connect(transport);
  try {
    return (await client.callTool({ name, arguments: {} })) as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
    };
  } finally {
    await client.close();
  }
}

const mcpStatus = async (accessToken: string) =>
  (
    await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_my_account', arguments: {} },
      }),
    })
  ).status;

describe('Akoste as its own authorization server (ADR 137)', () => {
  it('is found from the resource: its metadata names Akoste, with PKCE, iss, registration and metadata documents', async () => {
    const resource = (await (await fetch(`${origin}/.well-known/oauth-protected-resource/mcp`)).json()) as {
      authorization_servers: string[];
    };
    expect(resource.authorization_servers).toEqual([origin]);

    const metadata = (await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json()) as Record<
      string,
      unknown
    >;
    expect(metadata).toMatchObject({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      jwks_uri: `${origin}/oauth/jwks`,
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    });
    expect(metadata.code_challenge_methods_supported).toEqual(['S256']);
    const jwks = (await (await fetch(`${origin}/oauth/jwks`)).json()) as { keys: Record<string, unknown>[] };
    expect(jwks.keys).toEqual([expect.objectContaining({ kid: 'suite-key', kty: 'EC', crv: 'P-256' })]);
    expect(jwks.keys[0]).not.toHaveProperty('d');
  });

  it('registers no client it would hold a secret for', async () => {
    const accepted = await register({
      client_name: 'Public',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
    });
    expect(accepted.status).toBe(201);
    expect(accepted.body).not.toHaveProperty('client_secret');
    const confidential = await register({
      client_name: 'Confidential',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'client_secret_basic',
    });
    expect(confidential.status).toBe(400);
    expect(confidential.body.error).toBe('invalid_client_metadata');
    const keyless = await register({
      client_name: 'Keyless',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'private_key_jwt',
    });
    expect(keyless.status).toBe(400);
    const metadata = (await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json()) as {
      token_endpoint_auth_methods_supported: string[];
    };
    expect(metadata.token_endpoint_auth_methods_supported).toEqual(['none', 'private_key_jwt']);
  });

  it('signs the person in on Akoste, makes the consent the delegation, and issues a token the MCP server takes', async () => {
    const ana = await account('oauth-ana@example.com');
    const clientId = await publicClient('Assistant Ana');
    const flow = (await startAuthorization(clientId)) as Flow;
    expect(flow.html).toContain('Assistant Ana');
    expect(flow.html).toContain('name="password"');

    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-ana@example.com'));
    expect(html).toContain('Autoriser cet assistant');
    expect(html).toContain('lire votre profil');
    expect(html).toContain('lire vos réservations et vos devis');
    // A client registered on its own chose its name: the page says where it sends the person back, and that it is unverified.
    expect(html).toContain('<strong>assistant.example</strong>');
    expect(html).toContain('Akoste n’a pas vérifié cet assistant');

    const redirect = await consent(flow.browser, html!);
    expect(redirect.searchParams.get('state')).toBe(flow.state);
    expect(redirect.searchParams.get('iss')).toBe(origin);

    const { status, body } = await tokenFor(clientId, redirect, flow.verifier);
    expect(status).toBe(200);
    expect(body).toMatchObject({ token_type: 'Bearer', scope: SCOPE });
    expect(body.refresh_token).toEqual(expect.any(String));
    expect(decodeProtectedHeader(body.access_token)).toMatchObject({ typ: 'at+jwt', alg: 'ES256', kid: 'suite-key' });
    expect(decodeJwt(body.access_token)).toMatchObject({
      iss: origin,
      aud: RESOURCE,
      sub: ana.id,
      client_id: clientId,
    });

    const answer = await callTool(body.access_token, 'get_my_account');
    expect(answer.isError).toBeFalsy();
    expect(answer.structuredContent).toMatchObject({ id: ana.id });

    const agents = (await (await request('GET', '/accounts/me/agents', undefined, ana.token)).json()) as Record<
      string,
      unknown
    >[];
    expect(agents).toEqual([
      expect.objectContaining({ clientId, clientName: 'Assistant Ana', scopes: ['booking:read', 'profile:read'] }),
    ]);
  });

  it('asks for the second factor on a page of its own, the code alone, and refuses a wrong code', async () => {
    const ben = await account('oauth-ben@example.com');
    const secret = await withSecondFactor(ben.token);
    const clientId = await publicClient('Assistant Ben');
    const flow = (await startAuthorization(clientId)) as Flow;

    // The first step: the email and the password, as the site's sign-in asks them.
    expect(flow.html).toContain('name="email"');
    expect(flow.html).toContain('name="password"');
    expect(flow.html).not.toContain('name="code"');

    // The password is right: the second step asks for the code, and nothing else.
    const asked = await signIn(flow, 'oauth-ben@example.com');
    expect(asked.status).toBe(200);
    const askedHtml = await asked.text();
    expect(askedHtml).toContain('Vérification en deux étapes');
    expect(askedHtml).toContain('name="code"');
    expect(askedHtml).not.toContain('name="password"');
    expect(askedHtml).not.toContain('name="email"');
    expect(askedHtml).not.toContain(PASSWORD);
    expect(askedHtml).toContain('oauth-ben@example.com');

    const wrong = await flow.browser.post(formAction(askedHtml, 'login'), {
      csrf: csrfIn(askedHtml),
      code: [0, 1].some(offset => totp.codeAt(secret, stepAt(new Date()) + offset) === '000000') ? '111111' : '000000',
    });
    expect(wrong.status).toBe(401);
    const wrongHtml = await wrong.text();
    expect(wrongHtml).toContain('Ce code est incorrect');
    expect(wrongHtml).not.toContain('name="password"');

    // Confirming the second factor spent the current step's code: the next step's is the one the app shows next.
    const right = await flow.browser.post(formAction(wrongHtml, 'login'), {
      csrf: csrfIn(wrongHtml),
      code: totp.codeAt(secret, stepAt(new Date()) + 1),
    });
    const { html } = await follow(flow.browser, right);
    const redirect = await consent(flow.browser, html!);
    const { body } = await tokenFor(clientId, redirect, flow.verifier);
    expect(decodeJwt(body.access_token).sub).toBe(ben.id);
  });

  it('asks for the password again once the person chose another account, never taking a code alone for it', async () => {
    const cal = await account('oauth-cal@example.com');
    const secret = await withSecondFactor(cal.token);
    const clientId = await publicClient('Assistant Cal');
    const flow = (await startAuthorization(clientId)) as Flow;
    const askedHtml = await (await signIn(flow, 'oauth-cal@example.com')).text();

    // "Use another account" goes back to the first step, which lets the held sign-in go.
    const restart = /<a href="([^"]+)">Utiliser un autre compte<\/a>/.exec(askedHtml)![1];
    const again = await flow.browser.go(restart);
    const againHtml = await again.text();
    expect(againHtml).toContain('name="password"');

    const codeAlone = await flow.browser.post(formAction(againHtml, 'login'), {
      csrf: csrfIn(againHtml),
      code: totp.codeAt(secret, stepAt(new Date()) + 1),
    });
    expect(codeAlone.status).toBe(400);
    const expiredHtml = await codeAlone.text();
    expect(expiredHtml).toContain('La vérification a expiré');
    expect(expiredHtml).toContain('name="password"');
  });

  it('refuses a wrong password, a forged form, and the person who denies the assistant', async () => {
    await account('oauth-cleo@example.com');
    const clientId = await publicClient('Assistant Cleo');
    const flow = (await startAuthorization(clientId)) as Flow;

    const wrong = await flow.browser.post(formAction(flow.html, 'login'), {
      csrf: csrfIn(flow.html),
      email: 'oauth-cleo@example.com',
      password: 'not-the-password',
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain('E-mail ou mot de passe incorrect');

    const forged = await flow.browser.post(formAction(flow.html, 'login'), {
      csrf: 'forged',
      email: 'oauth-cleo@example.com',
      password: PASSWORD,
    });
    expect(forged.status).toBe(403);

    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-cleo@example.com'));
    const denied = await flow.browser.post(/action="([^"]+\/abort)"/.exec(html!)![1], { csrf: csrfIn(html!) });
    const { redirect } = await follow(flow.browser, denied);
    expect(redirect!.searchParams.get('error')).toBe('access_denied');
    expect(redirect!.searchParams.has('code')).toBe(false);
  });

  it('asks for the password again at the next authorization, even in the same browser', async () => {
    await account('oauth-hal@example.com');
    const clientId = await publicClient('Assistant Hal');
    const first = (await startAuthorization(clientId)) as Flow;
    const { html } = await follow(first.browser, await signIn(first, 'oauth-hal@example.com'));
    await consent(first.browser, html!);

    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: SCOPE,
      resource: RESOURCE,
      code_challenge: createHash('sha256').update(first.verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    const again = await first.browser.go(`/oauth/authorize?${query}`);
    const page = await (await first.browser.go(location(again))).text();
    expect(page).toContain('name="password"');
  });

  it('connects another account in the same browser right after a first one, ending the first sign-in', async () => {
    await account('oauth-ida@example.com');
    const jon = await account('oauth-jon@example.com');
    const clientId = await publicClient('Assistant Ida');
    const first = (await startAuthorization(clientId)) as Flow;
    const { html } = await follow(first.browser, await signIn(first, 'oauth-ida@example.com'));
    await consent(first.browser, html!);

    // The same browser, a minute later, another account: the library would ask to sign the first one out, on a page
    // Akoste does not serve; the earlier sign-in is ended instead, and the authorization goes on for the account given.
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: SCOPE,
      resource: RESOURCE,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    const opened = await first.browser.go(`/oauth/authorize?${query}`);
    const page = await first.browser.go(location(opened));
    const second: Flow = { browser: first.browser, verifier, state: '', page, html: await page.text() };
    const signedIn = await follow(second.browser, await signIn(second, 'oauth-jon@example.com'));
    expect(signedIn.html).toContain('Autoriser cet assistant');
    expect(signedIn.html).not.toContain('session/end');

    const { status, body } = await tokenFor(clientId, await consent(second.browser, signedIn.html!), verifier);
    expect(status).toBe(200);
    expect(decodeJwt(body.access_token)).toMatchObject({ sub: jon.id });
  });

  it('refuses the sign-in for a while after repeated failures, with the same answer as a wrong password', async () => {
    await account('oauth-ivy@example.com');
    const clientId = await publicClient('Assistant Ivy');
    const flow = (await startAuthorization(clientId)) as Flow;
    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await flow.browser.post(formAction(flow.html, 'login'), {
        csrf: csrfIn(flow.html),
        email: 'oauth-ivy@example.com',
        password: `wrong-${attempt}`,
      });
      expect(wrong.status).toBe(401);
    }
    const right = await signIn(flow, 'oauth-ivy@example.com');
    expect(right.status).toBe(401);
    expect(await right.text()).toContain('E-mail ou mot de passe incorrect');
  });

  it('takes a client by its metadata document, named as the document names it', async () => {
    await account('oauth-dan@example.com');
    const flow = (await startAuthorization(DOCUMENT_CLIENT)) as Flow;
    expect(flow.html).toContain('Doc Assistant');
    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-dan@example.com'));
    // Its host vouches for the name: the page says where it answers from, and no warning.
    expect(html).toContain('<strong>assistant.example</strong>');
    expect(html).not.toContain('n’a pas vérifié');
    const redirect = await consent(flow.browser, html!);
    const { status, body } = await tokenFor(DOCUMENT_CLIENT, redirect, flow.verifier);
    expect(status).toBe(200);
    expect(decodeJwt(body.access_token).client_id).toBe(DOCUMENT_CLIENT);
  });

  it('never fetches a metadata document at a private address, nor at an IP literal of one (ADR 157)', async () => {
    for (const clientId of [
      'https://inside.example/oauth/client.json',
      'https://169.254.169.254/latest/meta-data/client.json',
      'https://[::ffff:127.0.0.1]/oauth/client.json',
    ]) {
      const refused = await startAuthorization(clientId);
      expect([clientId, 'status' in refused ? refused.status : 'a flow']).toEqual([clientId, 400]);
      expect(asked).not.toContain(clientId);
    }
  });

  it('takes a client that signs its assertions with the key its document publishes, as ChatGPT does', async () => {
    await account('oauth-gus@example.com');
    const flow = (await startAuthorization(SIGNED_CLIENT)) as Flow;
    expect(flow.html).toContain('Signed Assistant');
    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-gus@example.com'));
    const redirect = await consent(flow.browser, html!);

    const unsigned = await tokenFor(SIGNED_CLIENT, redirect, flow.verifier);
    expect(unsigned.status).toBe(401);
    expect(unsigned.body.error).toBe('invalid_client');
    // The client is told `invalid_client` only; the log says which client, and why.
    expect(warnings).toContainEqual({
      message: 'The authorization server refused a request',
      meta: expect.objectContaining({
        event: 'grant.error',
        error: 'invalid_client',
        clientId: SIGNED_CLIENT,
        grantType: 'authorization_code',
        detail: expect.any(String),
      }),
    });

    const { status, body } = await tokenFor(
      SIGNED_CLIENT,
      redirect,
      flow.verifier,
      await clientAssertion(SIGNED_CLIENT),
    );
    expect(status).toBe(200);
    expect(decodeJwt(body.access_token)).toMatchObject({ client_id: SIGNED_CLIENT, aud: RESOURCE });
    expect((await callTool(body.access_token, 'get_my_account')).isError).toBeFalsy();
  });

  it('issues bearer tokens only, even to a client that sends a DPoP proof, since the resource reads bearer tokens', async () => {
    const metadata = (await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json()) as object;
    expect(metadata).not.toHaveProperty('dpop_signing_alg_values_supported');

    await account('oauth-jay@example.com');
    const clientId = await publicClient('Assistant Jay');
    const flow = (await startAuthorization(clientId)) as Flow;
    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-jay@example.com'));
    const redirect = await consent(flow.browser, html!);
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const proof = await new SignJWT({ htm: 'POST', htu: `${origin}/oauth/token` })
      .setProtectedHeader({ alg: 'ES256', typ: 'dpop+jwt', jwk: await exportJWK(publicKey) })
      .setJti(randomBytes(16).toString('hex'))
      .setIssuedAt()
      .sign(privateKey);
    const { status, body } = await tokenFor(clientId, redirect, flow.verifier, {}, { dpop: proof });
    expect(status).toBe(200);
    expect(body.token_type).toBe('Bearer');
    expect(decodeJwt(body.access_token)).not.toHaveProperty('cnf');
    expect((await callTool(body.access_token, 'get_my_account')).isError).toBeFalsy();
  });

  it('issues tokens for the MCP resource and no other', async () => {
    const clientId = await publicClient('Assistant Other');
    const refused = (await startAuthorization(clientId, { resource: 'https://elsewhere.example/api' })) as Response;
    const target = new URL(location(refused));
    expect(target.searchParams.get('error')).toBe('invalid_target');
  });

  it('rotates the refresh token, and a used one is refused', async () => {
    await account('oauth-eve@example.com');
    const clientId = await publicClient('Assistant Eve');
    const { body } = await connectAssistant(clientId, 'oauth-eve@example.com');

    const renewed = await refresh(clientId, body.refresh_token);
    expect(renewed.status).toBe(200);
    expect(renewed.body.refresh_token).not.toBe(body.refresh_token);
    expect(decodeJwt(renewed.body.access_token)).toMatchObject({ aud: RESOURCE });
    expect((await callTool(renewed.body.access_token, 'get_my_account')).isError).toBeFalsy();

    const replayed = await refresh(clientId, body.refresh_token);
    expect(replayed.status).toBe(400);
    expect(replayed.body.error).toBe('invalid_grant');
  });

  it('revokes the grant, its tokens with it, when a code spent is brought again (RFC 6749 §4.1.2)', async () => {
    await account('oauth-again@example.com');
    const clientId = await publicClient('Assistant Again');
    const flow = (await startAuthorization(clientId)) as Flow;
    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-again@example.com'));
    const redirect = await consent(flow.browser, html!);

    const first = await tokenFor(clientId, redirect, flow.verifier);
    expect(first.status).toBe(200);
    expect(await mcpStatus(first.body.access_token)).toBe(200);
    const again = await tokenFor(clientId, redirect, flow.verifier);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('invalid_grant');
    expect(await mcpStatus(first.body.access_token)).toBe(401);
    expect((await refresh(clientId, first.body.refresh_token)).body.error).toBe('invalid_grant');
  });

  it('exchanges a code once when two requests bring it at once, and revokes the grant it was for (RFC 9700 §4.14)', async () => {
    await account('oauth-twice@example.com');
    const clientId = await publicClient('Assistant Twice');
    const flow = (await startAuthorization(clientId)) as Flow;
    const { html } = await follow(flow.browser, await signIn(flow, 'oauth-twice@example.com'));
    const redirect = await consent(flow.browser, html!);

    const answers = await Promise.all([1, 2, 3].map(() => tokenFor(clientId, redirect, flow.verifier)));
    expect(answers.filter(answer => answer.status === 200)).toHaveLength(answers.some(a => a.status === 200) ? 1 : 0);
    expect(answers.filter(answer => answer.status === 400).every(answer => answer.body.error === 'invalid_grant')).toBe(
      true,
    );
    expect(answers.filter(answer => answer.status === 400).length).toBeGreaterThanOrEqual(2);
    // Whoever spent it first holds nothing more once the code was brought again: the grant is gone.
    const winner = answers.find(answer => answer.status === 200);
    if (winner) {
      expect(await mcpStatus(winner.body.access_token)).toBe(401);
      expect((await refresh(clientId, winner.body.refresh_token)).body.error).toBe('invalid_grant');
    }
  });

  it('renews a refresh token once when two requests bring it at once', async () => {
    await account('oauth-race@example.com');
    const clientId = await publicClient('Assistant Race');
    const { body } = await connectAssistant(clientId, 'oauth-race@example.com');

    const answers = await Promise.all([1, 2, 3].map(() => refresh(clientId, body.refresh_token)));
    const renewed = answers.filter(answer => answer.status === 200);
    expect(renewed.length).toBeLessThanOrEqual(1);
    expect(answers.filter(answer => answer.status === 400).every(answer => answer.body.error === 'invalid_grant')).toBe(
      true,
    );
    // A reuse revokes the grant: the token renewed in the race proves nothing either.
    for (const answer of renewed) expect((await refresh(clientId, answer.body.refresh_token)).status).toBe(400);
  });

  it('refreshes long after the sign-in session that connected the assistant has ended', async () => {
    await account('oauth-wes@example.com');
    const clientId = await publicClient('Assistant Wes');
    const { body } = await connectAssistant(clientId, 'oauth-wes@example.com');
    // The session the person signed in with lasts minutes; the connection must outlive it, for the refresh token's thirty days.
    await onDatabase(databaseUrl, client => client.query("DELETE FROM oauth.oauth_records WHERE model = 'Session'"));

    const renewed = await refresh(clientId, body.refresh_token);
    expect(renewed.status).toBe(200);
    expect((await callTool(renewed.body.access_token, 'get_my_account')).isError).toBeFalsy();
    expect((await refresh(clientId, renewed.body.refresh_token)).status).toBe(200);
  });

  it('stops a client the person revokes on Akoste: its token and its refresh token alike', async () => {
    const fay = await account('oauth-fay@example.com');
    const clientId = await publicClient('Assistant Fay');
    const { body } = await connectAssistant(clientId, 'oauth-fay@example.com');
    expect(await mcpStatus(body.access_token)).toBe(200);

    const [access] = (await (await request('GET', '/accounts/me/agents', undefined, fay.token)).json()) as {
      id: string;
    }[];
    const revoked = await request('POST', `/accounts/me/agents/${access.id}/revoke`, {}, fay.token);
    const operation = ((await revoked.json()) as { operationId?: string }).operationId;
    if (operation) expect((await settled(operation, fay.token)).status).toBe('SUCCESS');

    expect(await mcpStatus(body.access_token)).toBe(401);
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await refresh(clientId, body.refresh_token)).status === 400) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect((await refresh(clientId, body.refresh_token)).body.error).toBe('invalid_grant');

    // The person connects it again: their consent grants the access anew (ADR 138), the old token stays refused.
    const reconnected = await connectAssistant(clientId, 'oauth-fay@example.com');
    expect(await mcpStatus(reconnected.body.access_token)).toBe(200);
    expect(await mcpStatus(body.access_token)).toBe(401);
    const [regranted] = (await (await request('GET', '/accounts/me/agents', undefined, fay.token)).json()) as {
      id: string;
      status: string;
    }[];
    expect(regranted).toMatchObject({ id: access.id, status: 'granted' });
  });

  it('refuses the tokens of a session the account has moved on from', async () => {
    const gus = await account('oauth-gus@example.com');
    const clientId = await publicClient('Assistant Gus');
    const { body } = await connectAssistant(clientId, 'oauth-gus@example.com');
    expect(await mcpStatus(body.access_token)).toBe(200);

    // A suspension and a reinstatement move the account's session epoch on, as a new password does.
    const admin = await account(ADMIN);
    for (const [path, payload] of [
      ['suspend', { reason: 'checking the sessions' }],
      ['reinstate', { note: 'checked' }],
    ] as const) {
      const accepted = await request('POST', `/admin/accounts/${gus.id}/${path}`, payload, admin.token);
      const operation = ((await accepted.json()) as { operationId?: string }).operationId;
      if (operation) expect((await settled(operation, admin.token)).status).toBe('SUCCESS');
    }

    expect(await mcpStatus(body.access_token)).toBe(401);
    expect((await refresh(clientId, body.refresh_token)).body.error).toBe('invalid_grant');
  });
});
