import { createHmac, timingSafeEqual } from 'node:crypto';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { JWK } from 'jose';
import Provider, { errors, interactionPolicy } from 'oidc-provider';
import type { Configuration, KoaContextWithOIDC } from 'oidc-provider';

import { awaitOperation, Logger } from '@Architecture/Application';
import { Exception } from '@Architecture/Domain';
import { GuardedFetch } from '@Architecture/Infrastructure/Http/GuardedFetch';
import { Role } from '@SharedKernel/Domain';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { SignInCommandEvent } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandEvent';
import { ConsentAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/ConsentAgentAccess/ConsentAgentAccessCommandEvent';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { TwoFactorRequired, WrongTwoFactorCode } from '@Contexts/Accounts/Domain/Account/TwoFactorExceptions';
import { DELEGATION_SCOPES, delegationScopesOf } from '@Contexts/Accounts/Domain/AgentAccess/Scopes';
import { GRANT_CLAIM, SESSION_EPOCH_CLAIM } from '@Contexts/Accounts/Infrastructure/AkosteDelegatedTokens';

import { codePage, consentPage, languageOf, messagePage, signInPage } from '@Bootstrap/OAuth/interactionPages';
import { PendingSignIns } from '@Bootstrap/OAuth/pendingSignIns';
import { PostgresOAuthStore } from '@Bootstrap/OAuth/PostgresOAuthStore';
import { SignInAttempts } from '@Contexts/Accounts/Presentation/SignInAttempts';

/** Where the authorization server answers, under the issuer's origin (ADR 137). */
export const OAUTH_ROUTES = {
  authorization: '/oauth/authorize',
  token: '/oauth/token',
  jwks: '/oauth/jwks',
  registration: '/oauth/register',
  revocation: '/oauth/revoke',
  end_session: '/oauth/session/end',
  userinfo: '/oauth/userinfo',
  introspection: '/oauth/introspect',
  pushed_authorization_request: '/oauth/par',
} as const;

const INTERACTION = '/oauth/interaction';
/** How long an authorization waits for the person, from its first page to the consent. */
const INTERACTION_SECONDS = 600;

/** The lifetimes ADR 137 decides: an hour for an access token, thirty days unused for a refresh token. */
const ACCESS_TOKEN_SECONDS = 3600;
const REFRESH_TOKEN_SECONDS = 30 * 86400;

export interface AuthorizationServerOptions {
  /** The issuer: the API's origin, without a trailing slash; a function when it is known only once the server listens. */
  issuer: string | (() => string);
  /** Akoste's MCP resource, the one audience its access tokens carry. */
  resource: string;
  /** The private keys the tokens are signed with (EC P-256), the first one signing; configuration, never stored. */
  signingKeys: JWK[];
  /** The key the protocol's cookies and the forms' CSRF tokens are signed with, known once the database is migrated. */
  cookieKey: () => string;
  store: PostgresOAuthStore;
  accounts: IAccountQueries;
  logger: Logger;
  /**
   * What fetches a client's metadata document, its `jwks_uri` and its `sector_identifier_uri`, addresses an anonymous caller gives:
   * the building blocks' guarded fetch when not given (ADR 157) — https, a public host checked before connecting and at the
   * connection, each redirect checked — never the platform's own; a suite gives its own.
   */
  fetch?: typeof fetch;
  /** The failed sign-ins counted against guessing, the API's sign-in alike (ADR 137, ADR 159). */
  attempts: SignInAttempts;
  /** The site's origin: the pages' mark links to it, and a forgotten password is reset there. */
  site?: string;
}

/**
 * Akoste's own authorization server (ADR 137): the protocol is `oidc-provider`'s, mounted under `/oauth` and at the
 * well-known discovery paths; what is Akoste's is decided by the contexts' commands — the person signs in with `SignIn`
 * (the password, then the second factor when the account has it on), and the consent they give is `ConsentAgentAccess`, the
 * delegation of ADR 104, made before the code is issued. The person signs in at every authorization; nothing is remembered.
 *
 * The provider is built on the first request, once the issuer is known (a suite's server listens on a port of its own).
 */
export function serveAuthorizationServer(app: FastifyApplication, options: AuthorizationServerOptions): void {
  const { attempts } = options;
  const pending = new PendingSignIns(options.store.database, options.signingKeys[0]);
  const site = options.site;
  let built: Provider | undefined;
  const provider = (): Provider => (built ??= buildProvider(options));
  const issuer = () => (typeof options.issuer === 'function' ? options.issuer() : options.issuer);

  // The protocol's own endpoints: their bodies are the library's to read, so nothing parses them here.
  app.fastify.register(async (scope: FastifyInstance) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', (_request, _payload, done) => done(null));
    const forward = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.hijack();
      provider().callback()(request.raw, reply.raw);
    };
    for (const path of [
      ...Object.values(OAUTH_ROUTES),
      `${OAUTH_ROUTES.authorization}/:uid`,
      `${OAUTH_ROUTES.registration}/:clientId`,
      '/.well-known/oauth-authorization-server',
      '/.well-known/openid-configuration',
    ]) {
      scope.route({ method: ['GET', 'POST', 'OPTIONS', 'PUT', 'DELETE'], url: path, handler: forward });
    }
  });

  // The pages of the interaction: forms posted as `application/x-www-form-urlencoded`.
  app.fastify.register(async (scope: FastifyInstance) => {
    scope.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    const csrfOf = (uid: string) => createHmac('sha256', options.cookieKey()).update(`csrf:${uid}`).digest('base64url');
    const csrfHolds = (uid: string, given: unknown) => {
      const expected = Buffer.from(csrfOf(uid));
      const actual = Buffer.from(typeof given === 'string' ? given : '');
      return expected.length === actual.length && timingSafeEqual(expected, actual);
    };
    const html = (reply: FastifyReply, body: string, status = 200) =>
      reply.code(status).header('cache-control', 'no-store').type('text/html; charset=utf-8').send(body);
    const urls = (uid: string) => ({
      login: `${INTERACTION}/${uid}/login`,
      consent: `${INTERACTION}/${uid}/consent`,
      abort: `${INTERACTION}/${uid}/abort`,
    });
    const clientName = async (clientId: string): Promise<string> => {
      const client = await provider().Client.find(clientId);
      const named = client?.clientName;
      if (typeof named === 'string' && named.trim()) return named.trim();
      try {
        return new URL(clientId).host || clientId;
      } catch {
        return clientId;
      }
    };
    // Who the assistant is, as far as Akoste can tell: a client_id that is a URL is vouched for by the metadata document
    // its host serves (CIMD); one registered dynamically chose its own name, and only the host it redirects to says more.
    const clientOrigin = async (clientId: string): Promise<{ origin: string; verified: boolean }> => {
      const url = httpsUrl(clientId);
      if (url) return { origin: url.host, verified: true };
      const client = await provider().Client.find(clientId);
      const redirect = client?.redirectUris?.[0];
      return { origin: (redirect && hostOf(redirect)) || '', verified: false };
    };
    const details = async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        return await provider().interactionDetails(request.raw, reply.raw);
      } catch {
        return undefined;
      }
    };
    type Form = { csrf?: string; email?: string; password?: string; code?: string };

    scope.get<{ Params: { uid: string } }>(`${INTERACTION}/:uid`, async (request, reply) => {
      const language = languageOf(request.headers['accept-language']);
      const interaction = await details(request, reply);
      if (!interaction || interaction.uid !== request.params.uid)
        return html(reply, messagePage(language, 'expired', site), 400);
      const { uid, prompt, params } = interaction;
      const client = await clientName(String(params.client_id));
      if (prompt.name === 'login') {
        // The first step again: a sign-in held for its code is let go, as with "use another account".
        await pending.drop(uid);
        return html(
          reply,
          signInPage({ language, action: urls(uid).login, abort: urls(uid).abort, csrf: csrfOf(uid), client, site }),
        );
      }
      return html(
        reply,
        consentPage({
          language,
          action: urls(uid).consent,
          abort: urls(uid).abort,
          csrf: csrfOf(uid),
          client,
          ...(await clientOrigin(String(params.client_id))),
          scopes: requestedScopes(prompt.details),
          site,
        }),
      );
    });

    scope.post<{ Params: { uid: string }; Body: Form }>(`${INTERACTION}/:uid/login`, async (request, reply) => {
      const language = languageOf(request.headers['accept-language']);
      const interaction = await details(request, reply);
      const { uid } = request.params;
      if (!interaction || interaction.uid !== uid || interaction.prompt.name !== 'login') {
        return html(reply, messagePage(language, 'expired', site), 400);
      }
      const form = request.body ?? {};
      if (!csrfHolds(uid, form.csrf)) return html(reply, messagePage(language, 'expired', site), 403);
      const client = await clientName(String(interaction.params.client_id));
      const pages = { action: urls(uid).login, abort: urls(uid).abort, csrf: csrfOf(uid), site, language };
      const firstStep = (email: string, error?: 'refused' | 'codeExpired', status = 401) =>
        html(reply, signInPage({ ...pages, client, email, error }), status);
      const secondStep = (email: string, error?: 'wrongCode', status = 200) =>
        html(reply, codePage({ ...pages, restart: `${INTERACTION}/${uid}`, email, error }), status);

      // The second step sends the code alone: the email and the password are the first step's, held for it.
      const codeStep = form.code !== undefined && form.email === undefined;
      const held = codeStep ? await pending.of(uid) : undefined;
      if (codeStep && !held) return firstStep('', 'codeExpired', 400);
      const email = held?.email ?? String(form.email ?? '').trim();
      const password = held?.password ?? String(form.password ?? '');
      const proof = codeStep ? String(form.code ?? '').trim() : '';
      if (codeStep && !proof) return secondStep(email, 'wrongCode', 400);

      if (!(await attempts.allowed(email))) {
        await pending.drop(uid);
        return firstStep(email, 'refused');
      }
      const context = app.executionContext(request.executionContext?.traceId ?? uid);
      const command = SignInCommandEvent.set({
        email,
        password,
        ...(proof ? (/^[0-9]{6}$/.test(proof) ? { code: proof } : { recoveryCode: proof }) : {}),
      });
      const result = (await awaitOperation(context.eventBus.publish(command, context))).result;
      if (!result || result.isFailure()) {
        const error: unknown = result?.error;
        // The password was right and the account asks for its second factor: the code is asked, on its own page, and
        // nothing is counted against the person.
        if (error instanceof TwoFactorRequired && !codeStep) {
          await pending.hold(uid, { email, password });
          return secondStep(email);
        }
        await attempts.failed(email);
        // A code that does not prove the sign-in is asked again, for the same account.
        if (codeStep && (error instanceof TwoFactorRequired || error instanceof WrongTwoFactorCode)) {
          return secondStep(email, 'wrongCode', 401);
        }
        await pending.drop(uid);
        if (error !== undefined && !Exception.isException(error)) {
          options.logger.error('The authorization server could not sign the person in', error);
        }
        return firstStep(email, 'refused');
      }
      await pending.drop(uid);
      await attempts.succeeded(email);
      const signedIn = result.data as { accountId: string; sessionEpoch: number };
      // Nothing is remembered (ADR 137): a sign-in this browser made a moment ago for another account is ended here. The
      // library would otherwise answer with its own sign-out form, posted to a page Akoste does not serve, and the person
      // would be left on it.
      if (interaction.session && interaction.session.accountId !== signedIn.accountId) {
        await (await provider().Session.find(interaction.session.cookie))?.destroy();
        delete interaction.session;
        await interaction.save(INTERACTION_SECONDS);
      }
      reply.hijack();
      await provider().interactionFinished(
        request.raw,
        reply.raw,
        {
          login: { accountId: signedIn.accountId, remember: false, amr: codeStep ? ['pwd', 'otp'] : ['pwd'] },
          akoste: { sessionEpoch: signedIn.sessionEpoch },
        },
        { mergeWithLastSubmission: false },
      );
    });

    scope.post<{ Params: { uid: string }; Body: Form }>(`${INTERACTION}/:uid/consent`, async (request, reply) => {
      const language = languageOf(request.headers['accept-language']);
      const interaction = await details(request, reply);
      const { uid } = request.params;
      if (!interaction || interaction.uid !== uid || interaction.prompt.name !== 'consent' || !interaction.session) {
        return html(reply, messagePage(language, 'expired', site), 400);
      }
      if (!csrfHolds(uid, request.body?.csrf)) return html(reply, messagePage(language, 'expired', site), 403);
      const accountId = interaction.session.accountId;
      const clientId = String(interaction.params.client_id);
      const sessionEpoch = (interaction.lastSubmission as { akoste?: { sessionEpoch?: number } } | undefined)?.akoste
        ?.sessionEpoch;
      if (typeof sessionEpoch !== 'number') return html(reply, messagePage(language, 'expired', site), 400);

      // The consent is the delegation (ADR 104): made, widened, or granted anew after a revocation (ADR 138), as the person,
      // before any code is issued.
      const scopes = requestedScopes(interaction.prompt.details);
      const context = app.executionContext(request.executionContext?.traceId ?? uid, {
        subjectId: accountId,
        role: Role.USER,
      });
      const delegated = (
        await awaitOperation(
          context.eventBus.publish(
            ConsentAgentAccessCommandEvent.set({ clientId, clientName: await clientName(clientId), scopes }),
            context,
          ),
        )
      ).result;
      if (!delegated || delegated.isFailure()) {
        reply.hijack();
        const error = delegated?.error;
        return provider().interactionFinished(
          request.raw,
          reply.raw,
          {
            error: 'access_denied',
            error_description: Exception.isException(error) ? error.message : 'The delegation could not be made',
          },
          { mergeWithLastSubmission: false },
        );
      }

      const grant = new (provider().Grant)({ accountId, clientId });
      const missing = interaction.prompt.details as {
        missingOIDCScope?: string[];
        missingOIDCClaims?: string[];
        missingResourceScopes?: Record<string, string[]>;
      };
      if (missing.missingOIDCScope?.length) grant.addOIDCScope(missing.missingOIDCScope.join(' '));
      if (missing.missingOIDCClaims?.length) grant.addOIDCClaims(missing.missingOIDCClaims);
      for (const [indicator, resourceScopes] of Object.entries(missing.missingResourceScopes ?? {})) {
        grant.addResourceScope(indicator, resourceScopes.join(' '));
      }
      const grantId = await grant.save();
      await options.store.keepGrant(grantId, accountId, clientId, sessionEpoch);

      reply.hijack();
      await provider().interactionFinished(
        request.raw,
        reply.raw,
        { consent: { grantId } },
        { mergeWithLastSubmission: true },
      );
    });

    scope.post<{ Params: { uid: string }; Body: Form }>(`${INTERACTION}/:uid/abort`, async (request, reply) => {
      const language = languageOf(request.headers['accept-language']);
      const interaction = await details(request, reply);
      if (!interaction || interaction.uid !== request.params.uid)
        return html(reply, messagePage(language, 'expired', site), 400);
      if (!csrfHolds(request.params.uid, request.body?.csrf))
        return html(reply, messagePage(language, 'expired', site), 403);
      await pending.drop(request.params.uid);
      reply.hijack();
      await provider().interactionFinished(
        request.raw,
        reply.raw,
        { error: 'access_denied', error_description: 'The person did not allow the assistant' },
        { mergeWithLastSubmission: false },
      );
    });
  });

  function buildProvider({
    resource,
    signingKeys,
    cookieKey,
    store,
    accounts,
    logger,
    fetch: fetchImpl,
  }: AuthorizationServerOptions): Provider {
    const { Check, base } = interactionPolicy;
    const policy = base();
    // Every authorization asks for the account's own proofs, whatever the browser holds (ADR 137): none is remembered.
    policy
      .get('login')!
      .checks.add(
        new Check('sign_in_each_time', 'The person signs in to connect an assistant', (ctx: KoaContextWithOIDC) =>
          ctx.oidc.result?.login ? Check.NO_NEED_TO_PROMPT : Check.REQUEST_PROMPT,
        ),
      );

    const configuration: Configuration = {
      adapter: (model: string) => store.adapter(model),
      clients: [],
      routes: OAUTH_ROUTES,
      interactions: { url: (_ctx, interaction) => `${INTERACTION}/${interaction.uid}`, policy },
      cookies: { keys: [cookieKey()] },
      jwks: { keys: signingKeys as never },
      enabledJWA: {
        idTokenSigningAlgValues: ['ES256'],
        clientAuthSigningAlgValues: ['ES256', 'RS256', 'PS256', 'EdDSA'],
      } as Configuration['enabledJWA'],
      // A client authenticates with nothing (PKCE alone) or with an assertion signed by its own published key
      // (ChatGPT's metadata document asks for the latter); Akoste never holds a client's secret (ADR 137).
      clientAuthMethods: ['none', 'private_key_jwt'],
      scopes: ['openid', 'offline_access'],
      claims: { openid: ['sub'] },
      responseTypes: ['code'],
      pkce: { required: () => true },
      clientDefaults: {
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        id_token_signed_response_alg: 'ES256',
      },
      // No client secret: a public client, or one that signs its assertions with a key it publishes (ADR 137).
      extraClientMetadata: {
        properties: ['akoste_public'],
        validator(_ctx, key, _value, metadata) {
          if (key !== 'akoste_public') return;
          const method = metadata.token_endpoint_auth_method;
          if (method === 'none') return;
          if (method === 'private_key_jwt' && typeof metadata.jwks_uri === 'string') return;
          throw new errors.InvalidClientMetadata(
            'Akoste holds no client secret: token_endpoint_auth_method none, or private_key_jwt with a jwks_uri',
          );
        },
      },
      // The consent is asked at every authorization, the grant made on it the one the code is issued under.
      loadExistingGrant: async (ctx: KoaContextWithOIDC) => {
        const grantId = (ctx.oidc.result as { consent?: { grantId?: string } } | undefined)?.consent?.grantId;
        return grantId ? ctx.oidc.provider.Grant.find(grantId) : undefined;
      },
      // An account that is no longer open, or a grant made at a session epoch the account has moved on from, gets no token.
      findAccount: async (_ctx, sub, token) => {
        const account = await accounts.findAdministeredView(sub);
        if (account?.status !== 'active') return undefined;
        const grantId = (token as { grantId?: string } | undefined)?.grantId;
        if (grantId) {
          const epoch = await store.epochOf(grantId);
          if (epoch !== null && !(await accounts.isCurrentSession(sub, epoch))) return undefined;
        }
        return { accountId: sub, claims: async () => ({ sub }) };
      },
      extraTokenClaims: async (_ctx, token) => {
        const grantId = (token as { grantId?: string }).grantId;
        const epoch = grantId ? await store.epochOf(grantId) : null;
        // The grant rides beside the epoch (ADR 138): once forgotten on a revocation, its tokens prove nothing.
        return epoch === null ? undefined : { [SESSION_EPOCH_CLAIM]: epoch, [GRANT_CLAIM]: grantId };
      },
      issueRefreshToken: async (_ctx, client) => client.grantTypeAllowed('refresh_token'),
      // A connection outlives the sign-in it was made in (ten minutes): its refresh token lasts thirty days unused, whether or
      // not the client asked for offline_access, which assistants do not. The library would otherwise tie the code, and every
      // token refreshed from it, to that session, and the assistant would be disconnected an hour later. What ends a connection
      // is the person's: a revocation, a password changed or every session ended (the epoch, ADR 68), never the sign-in page.
      expiresWithSession: async () => false,
      rotateRefreshToken: true,
      ttl: {
        AccessToken: ACCESS_TOKEN_SECONDS,
        AuthorizationCode: 60,
        IdToken: ACCESS_TOKEN_SECONDS,
        Interaction: INTERACTION_SECONDS,
        Session: 600,
        Grant: 365 * 86400,
        RefreshToken: () => REFRESH_TOKEN_SECONDS,
      },
      clientBasedCORS: () => true,
      features: {
        devInteractions: { enabled: false },
        // The resource server reads `Authorization: Bearer` only: a token bound to a DPoP key would be one it cannot take.
        dPoP: { enabled: false },
        registration: { enabled: true },
        revocation: { enabled: true },
        userinfo: { enabled: false },
        rpInitiatedLogout: { enabled: false },
        clientIdMetadataDocument: { enabled: true, ack: 'draft-03' },
        resourceIndicators: {
          enabled: true,
          defaultResource: () => resource,
          useGrantedResource: () => true,
          getResourceServerInfo: (_ctx, indicator) => {
            if (indicator !== resource) throw new errors.InvalidTarget();
            return {
              scope: DELEGATION_SCOPES.join(' '),
              audience: resource,
              accessTokenTTL: ACCESS_TOKEN_SECONDS,
              accessTokenFormat: 'jwt',
              jwt: { sign: { alg: 'ES256' } },
            };
          },
        },
      } as Configuration['features'],
      fetch: fetchImpl ?? new GuardedFetch({ timeoutMs: 2500 }).asFetch(),
      // The library reads a client's metadata document to 5 KB; its keys and its sector identifier are bounded too (ADR 157).
      fetchResponseBodyLimits: {
        'client_id metadata document': 5 * 1024,
        jwks_uri: 64 * 1024,
        sector_identifier_uri: 64 * 1024,
      },
      renderError: async (ctx, out) => {
        ctx.type = 'html';
        ctx.body = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Akoste</title></head><body><h1>Akoste</h1><p>${String(
          out.error_description ?? out.error,
        ).replace(/[&<>"']/g, '')}</p></body></html>`;
      },
    } as Configuration;

    const built = new Provider(issuer(), configuration);
    // Behind the platform's proxy, the scheme the client used is the forwarded one.
    built.proxy = true;
    built.on('server_error', (_ctx: unknown, error: Error) => logger.error('The authorization server failed', error));
    // Every refusal the protocol answers, with its reason and the client it answered: what the client sees is only `error`.
    for (const event of REFUSAL_EVENTS) {
      built.on(event as 'grant.error', (ctx: KoaContextWithOIDC, error: OAuthRefusal) =>
        logger.warn('The authorization server refused a request', refusalOf(event, ctx, error)),
      );
    }
    return built;
  }
}

/** The library's events for a refused request, by endpoint. */
const REFUSAL_EVENTS = [
  'authorization.error',
  'grant.error',
  'registration_create.error',
  'revocation.error',
  'pushed_authorization_request.error',
] as const;

/** A refusal as the library throws it: the protocol's error, what the client is told, and what only the server knows. */
interface OAuthRefusal {
  error?: string;
  error_description?: string;
  error_detail?: string;
  message?: string;
}

/** What a refusal is logged with: never a code, a token or an assertion, only what names the client and the reason. */
export function refusalOf(event: string, ctx: KoaContextWithOIDC | undefined, error: OAuthRefusal) {
  const params = (ctx?.oidc?.params ?? {}) as Record<string, unknown>;
  const clientId = ctx?.oidc?.client?.clientId ?? (typeof params.client_id === 'string' ? params.client_id : undefined);
  return {
    event,
    error: error.error ?? error.message,
    description: error.error_description,
    detail: error.error_detail,
    clientId,
    grantType: typeof params.grant_type === 'string' ? params.grant_type : undefined,
  };
}

/** The delegation scopes an interaction asks the person to consent to, in the list's order. */
function requestedScopes(details: unknown): string[] {
  const missing = (details as { missingResourceScopes?: Record<string, string[]> }).missingResourceScopes ?? {};
  return delegationScopesOf(Object.values(missing).flat());
}

function httpsUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

function hostOf(value: string): string | undefined {
  try {
    return new URL(value).host || undefined;
  } catch {
    return undefined;
  }
}
