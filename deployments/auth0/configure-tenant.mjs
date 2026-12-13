#!/usr/bin/env node
/**
 * Configures an Auth0 tenant as the authorization server of Port Ouvert's MCP resource (ADR 103, addendum of
 * 28 November 2026; the scopes of ADR 104). Idempotent: run it again after a change and it brings the tenant to
 * what is written here; nothing is deleted.
 *
 *   AUTH0_DOMAIN=<tenant>.eu.auth0.com \
 *   AUTH0_MGMT_CLIENT_ID=… AUTH0_MGMT_CLIENT_SECRET=… \
 *   MCP_RESOURCE=https://api.openstay.example/mcp \
 *   node deployments/auth0/configure-tenant.mjs [--dry-run] [--grants-app] [--promote-connections=a,b]
 *
 * What it does, in order:
 *   1. tenant settings: the resource parameter compatibility profile, the issuer in authorization responses, Client
 *      ID Metadata Documents (and their dynamic registration, where the tenant is entitled), Dynamic Client
 *      Registration in strict mode as the fallback;
 *   2. the API (resource server) that is the MCP resource: RS256, the RFC 9068 dialect, the scopes of SCOPES, no RBAC;
 *   3. the default grant that lets a third-party client (CIMD or DCR) ask the person for those scopes;
 *   4. the post-login Action that adds the email claims, deployed and bound to the trigger;
 *   5. with --promote-connections: the named connections made domain-level, as third-party clients need;
 *   6. with --grants-app: the machine-to-machine application Port Ouvert uses to delete a person's grant (ADR 104).
 * It ends by printing the protected resource metadata Port Ouvert will publish, and the environment it needs.
 *
 * Credentials: a machine-to-machine application authorized on the Auth0 Management API with the scopes listed in
 * MANAGEMENT_SCOPES (made once in the Dashboard), or a token in AUTH0_MGMT_TOKEN. Nothing is stored; nothing is logged
 * but the names of what was created or updated.
 */

const MANAGEMENT_SCOPES = [
  'read:tenant_settings',
  'update:tenant_settings',
  'read:resource_servers',
  'create:resource_servers',
  'update:resource_servers',
  'read:client_grants',
  'create:client_grants',
  'update:client_grants',
  'read:actions',
  'create:actions',
  'update:actions',
  'read:triggers',
  'update:triggers',
  'read:connections',
  'update:connections',
  'read:clients',
  'create:clients',
];

/** The scopes of ADR 104, as the resource server declares them and the consent screen shows them. */
export const SCOPES = [
  ['accommodation:read', 'Read accommodations, their calendars, prices and reviews'],
  ['accommodation:write', 'Publish and change your accommodations'],
  ['booking:read', 'Read your quotes, holds, requests and bookings'],
  ['booking:write', 'Quote, hold and request a stay for you'],
  ['payment:read', 'Read your payments and refunds'],
  ['payment:write', 'Pay for a booking you approved'],
  ['message:read', 'Read your conversations'],
  ['message:write', 'Send messages for you'],
  ['profile:read', 'Read your profile'],
  ['profile:write', 'Ask you to approve an operation on Port Ouvert'],
  ['moderation:read', 'Read the verification requests and the reports, if you are an administrator'],
  ['moderation:write', 'Verify listings and close reports on your approval, if you are an administrator'],
];

const ACTION_NAME = 'openstay-mcp-email-claims';
const GRANTS_APP_NAME = 'Port Ouvert grant revocation';

function env(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`${name} is not set`);
  }
  return value;
}

const flags = new Map(
  process.argv.slice(2).map(argument => {
    const [key, value] = argument.replace(/^--/, '').split('=');
    return [key, value ?? true];
  }),
);
const dryRun = flags.has('dry-run');

/** The script's one output: what it did, never a secret. */
const say = line => process.stdout.write(`${line}\n`);

const domain = env('AUTH0_DOMAIN')
  .replace(/^https?:\/\//, '')
  .replace(/\/$/, '');
const issuer = `https://${domain}/`;
const managementAudience = `${issuer}api/v2/`;
const resource = env('MCP_RESOURCE');
const claimsNamespace = env('OPENSTAY_CLAIMS_NAMESPACE', 'https://openstay.app/');
const apiName = env('MCP_API_NAME', 'Port Ouvert MCP');

async function managementToken() {
  if (process.env.AUTH0_MGMT_TOKEN) return process.env.AUTH0_MGMT_TOKEN;
  const response = await fetch(`${issuer}oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: env('AUTH0_MGMT_CLIENT_ID'),
      client_secret: env('AUTH0_MGMT_CLIENT_SECRET'),
      audience: managementAudience,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `the Management API refused the credentials (${response.status}); the application needs: ${MANAGEMENT_SCOPES.join(' ')}`,
    );
  }
  return (await response.json()).access_token;
}

const token = await managementToken();

// The scopes the token holds, read from its payload, so that a missing permission is named before the first call.
{
  const [, payload] = token.split('.');
  const claims = payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : {};
  const held = new Set(String(claims.scope ?? '').split(' '));
  const missing = MANAGEMENT_SCOPES.filter(scope => !held.has(scope));
  if (missing.length) {
    throw new Error(
      `the application lacks ${missing.length} Management API permission(s): ${missing.join(' ')}\n` +
        '  (Dashboard → Applications → APIs → Auth0 Management API → Machine to Machine Applications → the application → Permissions)',
    );
  }
}

/** One call to the Management API; a 4xx is returned as `{ status, error }`, never thrown, so each step decides. */
async function call(method, path, body) {
  if (dryRun && method !== 'GET') {
    say(`  would ${method} ${path} ${body ? JSON.stringify(body) : ''}`);
    return { status: 0, data: null };
  }
  const response = await fetch(`${managementAudience}${path.replace(/^\//, '')}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (response.status >= 500) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return { status: response.status, data, error: response.ok ? undefined : (data?.message ?? text) };
}

function must(result, what) {
  if (result.error) throw new Error(`${what}: ${result.status} ${result.error}`);
  return result.data;
}

// 1. The tenant's settings.
say('1. tenant settings');
{
  const settings = must(await call('GET', '/tenants/settings'), 'reading the tenant settings');
  const wanted = {
    resource_parameter_profile: 'compatibility',
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
    dynamic_client_registration_security_mode: 'strict',
    flags: { enable_dynamic_client_registration: true },
  };
  must(await call('PATCH', '/tenants/settings', wanted), 'updating the tenant settings');
  say('  resource parameter profile: compatibility; iss in authorization responses; CIMD; DCR strict');
  if (settings?.client_id_metadata_document_dynamic_registration_supported !== true) {
    const dynamic = await call('PATCH', '/tenants/settings', {
      client_id_metadata_document_dynamic_registration_supported: true,
    });
    if (dynamic.error) {
      say(`  CIMD dynamic registration: not enabled (${dynamic.status} ${dynamic.error});`);
      say('    the tenant is not entitled yet: register each client’s metadata document by hand meanwhile');
    } else say('  CIMD dynamic registration: enabled');
  } else say('  CIMD dynamic registration: already enabled');
}

// 2. The resource server.
say('2. the API that is the MCP resource');
let api;
{
  const existing = must(
    await call('GET', `/resource-servers?identifiers=${encodeURIComponent(resource)}`),
    'listing the resource servers',
  );
  const shape = {
    name: apiName,
    scopes: SCOPES.map(([value, description]) => ({ value, description })),
    signing_alg: 'RS256',
    token_dialect: 'rfc9068_profile',
    enforce_policies: false,
    skip_consent_for_verifiable_first_party_clients: false,
    allow_offline_access: true,
    token_lifetime: 3600,
  };
  const found = Array.isArray(existing) ? existing.find(server => server.identifier === resource) : undefined;
  if (found) {
    api = must(await call('PATCH', `/resource-servers/${found.id}`, shape), 'updating the resource server') ?? found;
    say(`  updated ${resource}`);
  } else {
    let created = await call('POST', '/resource-servers', {
      ...shape,
      identifier: resource,
      type: 'model_context_protocol_server',
    });
    if (created.error) {
      say(`  the MCP type is not available here (${created.status}); creating the API without it`);
      created = await call('POST', '/resource-servers', { ...shape, identifier: resource });
    }
    api = must(created, 'creating the resource server');
    say(`  created ${resource}`);
  }
}

// 3. The default grant for third-party clients: what a CIMD or DCR client may ask the person for.
say('3. the default grant for third-party clients');
{
  const grants = must(
    await call('GET', `/client-grants?audience=${encodeURIComponent(resource)}`),
    'listing the client grants',
  );
  const scope = SCOPES.map(([value]) => value);
  const defaultGrant = Array.isArray(grants)
    ? grants.find(
        grant => grant.default_for === 'third_party_clients' || (!grant.client_id && grant.audience === resource),
      )
    : undefined;
  if (defaultGrant) {
    must(await call('PATCH', `/client-grants/${defaultGrant.id}`, { scope }), 'updating the default grant');
    say(`  updated: every third-party client may ask for the ${SCOPES.length} scopes`);
  } else {
    let created = await call('POST', '/client-grants', {
      audience: resource,
      default_for: 'third_party_clients',
      subject_type: 'user',
      scope,
    });
    if (created.error && created.status === 400) {
      created = await call('POST', '/client-grants', { audience: resource, default_for: 'third_party_clients', scope });
    }
    must(created, 'creating the default grant');
    say(`  created: every third-party client may ask the person for the ${SCOPES.length} scopes`);
  }
}

// 4. The post-login Action, deployed and bound.
say('4. the post-login Action that adds the email claims');
{
  const { readFile } = await import('node:fs/promises');
  const code = await readFile(new URL('./post-login-add-email-claims.js', import.meta.url), 'utf8');
  const list = must(
    await call('GET', `/actions/actions?actionName=${encodeURIComponent(ACTION_NAME)}`),
    'listing the actions',
  );
  const found = list?.actions?.find(action => action.name === ACTION_NAME);
  const secrets = [
    { name: 'MCP_RESOURCE', value: resource },
    { name: 'CLAIMS_NAMESPACE', value: claimsNamespace },
  ];
  let actionId = found?.id;
  if (found) {
    must(
      await call('PATCH', `/actions/actions/${found.id}`, { code, runtime: 'node22', secrets }),
      'updating the action',
    );
    must(await call('POST', `/actions/actions/${found.id}/deploy`), 'deploying the action');
    say(`  updated and deployed ${ACTION_NAME}`);
  } else {
    const created = must(
      await call('POST', '/actions/actions', {
        name: ACTION_NAME,
        supported_triggers: [{ id: 'post-login', version: 'v3' }],
        code,
        runtime: 'node22',
        secrets,
        deploy: true,
      }),
      'creating the action',
    );
    actionId = created?.id;
    say(`  created and deployed ${ACTION_NAME}`);
  }
  const bindings = must(await call('GET', '/actions/triggers/post-login/bindings'), 'reading the trigger bindings');
  const bound = bindings?.bindings ?? [];
  if (actionId && !bound.some(binding => binding.action?.id === actionId || binding.action?.name === ACTION_NAME)) {
    must(
      await call('PATCH', '/actions/triggers/post-login/bindings', {
        bindings: [
          ...bound.map(binding => ({
            ref: { type: 'action_id', value: binding.action.id },
            display_name: binding.display_name,
          })),
          { ref: { type: 'action_id', value: actionId }, display_name: ACTION_NAME },
        ],
      }),
      'binding the action to post-login',
    );
    say('  bound to the post-login trigger, after the existing bindings');
  } else if (dryRun && !actionId) say('  would bind it to the post-login trigger, after the existing bindings');
  else say('  already bound to the post-login trigger');
}

// 5. Connections promoted to the domain level, so that third-party clients may use them.
if (flags.has('promote-connections')) {
  say('5. domain-level connections');
  const names = String(flags.get('promote-connections')).split(',').filter(Boolean);
  const connections = must(await call('GET', '/connections?per_page=100&page=0'), 'listing connections');
  for (const name of names) {
    const connection = connections.find(candidate => candidate.name === name);
    if (!connection) say(`  ${name}: no such connection`);
    else if (connection.is_domain_connection) say(`  ${name}: already domain-level`);
    else {
      must(await call('PATCH', `/connections/${connection.id}`, { is_domain_connection: true }), `promoting ${name}`);
      say(`  ${name}: promoted`);
    }
  }
}

// 6. The application Port Ouvert deletes a person's grant with (ADR 104, the best-effort call).
if (flags.has('grants-app')) {
  say('6. the machine-to-machine application for grant revocation');
  const clients = must(await call('GET', '/clients?app_type=non_interactive&fields=client_id,name'), 'listing clients');
  let client = clients.find(candidate => candidate.name === GRANTS_APP_NAME);
  if (!client) {
    client = must(
      await call('POST', '/clients', {
        name: GRANTS_APP_NAME,
        app_type: 'non_interactive',
        grant_types: ['client_credentials'],
        is_first_party: true,
        description: 'Port Ouvert deletes a person’s grant to an agent here when they revoke it (ADR 104).',
      }),
      'creating the application',
    );
    say(`  created ${GRANTS_APP_NAME}: client id ${client?.client_id}; read its secret in the Dashboard`);
  } else say(`  ${GRANTS_APP_NAME} exists: client id ${client.client_id}`);
  const grants = must(
    await call(
      'GET',
      `/client-grants?client_id=${client?.client_id}&audience=${encodeURIComponent(managementAudience)}`,
    ),
    'listing the grants of the application',
  );
  if (client?.client_id && !(Array.isArray(grants) && grants.length)) {
    must(
      await call('POST', '/client-grants', {
        client_id: client.client_id,
        audience: managementAudience,
        scope: ['read:grants', 'delete:grants'],
      }),
      'authorizing the application on the Management API',
    );
    say('  authorized on the Management API for read:grants and delete:grants, nothing else');
  } else say('  already authorized on the Management API');
}

say('\nThe protected resource metadata Port Ouvert publishes (RFC 9728):');
say(
  JSON.stringify(
    {
      resource,
      authorization_servers: [issuer],
      scopes_supported: SCOPES.map(([value]) => value),
      bearer_methods_supported: ['header'],
    },
    null,
    2,
  ),
);
say('\nWhat a directory’s client (ChatGPT, Codex) reads of the tenant (ADR 113):');
say(`  OpenID discovery ${issuer}.well-known/openid-configuration (S256, the iss parameter, CIMD, DCR)`);
say(`  user info ${issuer}userinfo: email and email_verified, for a token asked with openid and email`);
say('  the client’s metadata document https://chatgpt.com/oauth/client.json, fetched by the tenant (CIMD);');
say('  while the tenant is not entitled to dynamic CIMD registration, register that URL by hand (README)');
say('\nPort Ouvert’s environment:');
say(`  AUTH0_DOMAIN=${domain}`);
say(`  MCP_RESOURCE=${resource}`);
say(`  OPENSTAY_CLAIMS_NAMESPACE=${claimsNamespace}`);
say(`  (issuer ${issuer}, keys at ${issuer}.well-known/jwks.json${api?.id ? `, API ${api.id}` : ''})`);
