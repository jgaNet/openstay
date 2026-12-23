import { v4 as uuidv4 } from 'uuid';
import { AddressInfo } from 'net';
import { Server } from 'node:http';

import Fastify, {
  FastifyError,
  FastifyInstance,
  FastifyPluginCallback,
  FastifyPluginOptions,
  FastifyReply,
  FastifyRequest,
} from 'fastify';
import fastifyCors from '@fastify/cors';
import fastifyRateLimit, { FastifyRateLimitStoreCtor } from '@fastify/rate-limit';

import { Role } from '@SharedKernel/Domain';
import { CommandEvent, Exception, IResult } from '@Architecture/Domain';
import {
  Application,
  CommandHandler,
  ExecutionContext,
  ExecutionContextOptions,
  Logger,
  OperationStatus,
  awaitOperation,
} from '@Architecture/Application';
import type { AwaitCommandOptions } from '@Bootstrap/Fastify/fastify';
import { addressOf, METRICS_PATH, Metrics } from '@Bootstrap/Fastify/metrics';
import { formatOf } from '@Architecture/Presentation/Format';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { UnitOfWork } from '@Architecture/Application';
import {
  ProtectedResource,
  protectedResourceMetadataUrl,
  serveProtectedResource,
  wwwAuthenticate,
} from '@Bootstrap/Fastify/protectedResource';

const ANONYMOUS = { subjectId: '', role: Role.GUEST };

/**
 * A trace a request may bring in `x-trace-id` (ADR 158): a UUID, or letters, digits and dashes, 64 at most. Anything else (a
 * header injected, a log line forged, a megabyte) is not taken: the request gets a trace of its own.
 */
const TRACE_ID = /^[A-Za-z0-9-]{1,64}$/;

/** The trace the header carries when it is one the server keeps, undefined otherwise. */
export function acceptedTraceId(header: unknown): string | undefined {
  return typeof header === 'string' && TRACE_ID.test(header) ? header : undefined;
}

/**
 * The headers every answer carries (ADR 158), the API's, the MCP endpoint's and the authorization server's pages alike: no
 * content sniffing, no referrer, and no frame may show a page of this server (its sign-in and consent pages above all). Set
 * on the raw response at the start, so that an answer a route writes itself (the MCP endpoint, the authorization server's
 * protocol) carries them too. HSTS is the ingress's (ingress-nginx sets it on every TLS host).
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
};

/** The limit a request is held to (ADR 158): the bucket it counts in, how many in a window, and whether a caller counts by account. */
export interface RateLimit {
  bucket: string;
  max: number;
  /** True when a signed-in caller counts by account rather than by address: an assistant's server calls for many people. */
  byAccount?: boolean;
}

/** Which limit each request is held to, over one window; undefined for a request that is not limited (a provider's webhook). */
export interface RateLimits {
  windowMs: number;
  limitOf(request: FastifyRequest): RateLimit | undefined;
  /** Where the requests are counted (ADR 159): the database's rows in production; none, this process's memory. */
  store?: FastifyRateLimitStoreCtor;
}

/** A request over its limit (ADR 158): `429` with `Retry-After`, named. */
class TooManyRequests extends Error {
  readonly statusCode = 429;
  constructor(readonly retryAfterSeconds: number) {
    super(`Too many requests: try again in ${retryAfterSeconds} second(s)`);
  }
  get body() {
    return { error: 'TooManyRequests', message: this.message };
  }
}

/** What an HTML fragment may carry of a text: its characters, never its markup. */
function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

/** What a caller nobody signed in is answered, at once, for a command its handler does not open to anyone. */
const AUTHENTICATION_REQUIRED = { message: 'Authentication required' };

/** Runs a command for the authentication, before anyone is signed in; its result, or undefined when it did not end in time. */
export type RunCommand = (command: CommandEvent<unknown>) => Promise<IResult<unknown> | undefined>;

/** A caller the authentication refuses outright, by name, before any route runs (ADR 104: a client the account revoked). */
export interface AuthenticationRefusal {
  status: number;
  error: string;
  message: string;
}

/**
 * The API does not serve an agent (ADR 104, ADR 105): a token of the authorization server is for the MCP channel, until the
 * public API is served to agents too, under the same scopes (phase 5). The person's own tokens are untouched.
 */
const DELEGATED_TOKEN_NOT_ACCEPTED = {
  error: 'DelegatedTokenNotAccepted',
  message: 'A token of the authorization server is for the MCP channel; the API is not served to agents yet',
};

/**
 * Whether a request reaches a route of the API. Decided on the route the router matched, never on the raw URL alone: the router
 * decodes the path before matching, so `/%761/…` or `/v%31/…` runs a `/v1/…` route, and a test on the raw URL would let it by.
 * The decoded path is checked too, so that a path the router would answer under the prefix is held whatever it matched.
 */
function servesTheApi(request: FastifyRequest, apiPrefix: string): boolean {
  const prefix = `/${apiPrefix}`;
  const under = (path: string | undefined) => path !== undefined && (path === prefix || path.startsWith(`${prefix}/`));
  if (under(request.routeOptions.url)) return true;
  const raw = request.url.split('?')[0];
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // A path that does not decode matches no route of the API either; holding it costs nothing.
    return true;
  }
  return under(raw) || under(decoded);
}

/**
 * The status a refusal answered at once takes, by the rule's kind (request 1: `401`, `403`, `404`,
 * `409` or `422`, as fits); a rule of a context's own is a `422`.
 */
const REFUSAL_STATUS: Record<string, number> = {
  NotFound: 404,
  NotAllowed: 403,
  ConcurrencyConflict: 409,
  // A token's subject nobody answers to is a caller who is not signed in; an account that has not verified its email is a
  // signed-in one the rule refuses (ADR 103, API-CALLER-AT-TRANSPORT).
  UnknownSubject: 401,
  AccountEmailNotVerified: 403,
  // A client the account revoked proves nothing from then on (ADR 104).
  AccessRevoked: 401,
  // A passport is shown only to the hosts its traveller asked to stay with: anyone else signed in is refused (ADR 145).
  PassportNotShared: 403,
};

export interface FastifyApplicationOptions {
  logger: Logger;
  /** Every route is served under it: `v1` serves `/notes` at `/v1/notes`. */
  apiPrefix: string;
  /** The port `start()` listens on when it is given none; 0 asks the OS for a free one. */
  port?: number;
  /** The interface `start()` binds: `127.0.0.1` unless given; a container serving others binds `0.0.0.0`. */
  host?: string;
  /** The origins a front end may call the API from (CORS); none: same-origin clients only. */
  webOrigins?: string[];
  /**
   * Says who is calling, by setting `request.auth` (and `request.agent` for a client acting for the caller); the context
   * that owns accounts provides it. A caller it refuses outright, by name, is answered at once and no route runs.
   * Without one, every caller is anonymous. `run` lets it run a command before anyone is signed in,
   * as a route would (linking a token's subject to an account the first time it is seen, ADR 103):
   * the command is published on the bus in a context of its own and its outcome waited for.
   */
  authenticate?(request: FastifyRequest, run: RunCommand): Promise<AuthenticationRefusal | void>;
  /**
   * What this server is as an OAuth 2.1 resource server (ADR 103): with it, the protected resource
   * metadata is served at its well-known paths and every 401 names it in `WWW-Authenticate`, so
   * that a client with no token learns where to get one. Without it, nothing is published.
   */
  protectedResource?: ProtectedResource;
  /**
   * Makes the unit of work of each request's context: a request-scoped thing, so one per call.
   * Without one, the in-memory unit of work (the tests' and the reference's default).
   */
  unitOfWork?: () => UnitOfWork;
  /**
   * Which proxies are believed about the client's address (ADR 158), as Fastify's `trustProxy` takes it: a hop count (`1` for
   * the ingress in front), or addresses and CIDRs. None: the client's address is the connection's, and `X-Forwarded-For` is ignored.
   */
  trustProxy?: number | string;
  /** The limits requests are held to (ADR 158); none: nothing is limited. */
  rateLimits?: RateLimits;
  /** What the operators watch (ADR 211), served on its own port while the API listens; none: nothing is measured nor served. */
  metrics?: { metrics: Metrics; port: number };
}

/**
 * The transport, and nothing of the business: a Fastify server that gives each request its
 * identity and its ExecutionContext, serves the routes it is given under one prefix, and
 * listens. It names no context; a composition root (createApplication.ts) builds one, sets the
 * bus, registers the modules and the routes, and starts it.
 */
export class FastifyApplication extends Application {
  readonly fastify: FastifyInstance;
  readonly logger: Logger;
  readonly apiPrefix: string;
  readonly port: number;
  readonly host: string;
  readonly #unitOfWork: () => UnitOfWork;
  readonly #metrics: { metrics: Metrics; port: number } | undefined;
  #metricsServer: Server | undefined;

  constructor({
    logger,
    apiPrefix,
    port = 0,
    host = '127.0.0.1',
    webOrigins = [],
    authenticate,
    protectedResource,
    unitOfWork = () => new InMemoryUnitOfWork(),
    trustProxy,
    rateLimits,
    metrics,
  }: FastifyApplicationOptions) {
    super();
    this.#metrics = metrics;
    this.logger = logger;
    this.apiPrefix = apiPrefix;
    this.port = port;
    this.host = host;
    this.#unitOfWork = unitOfWork;
    // Bodies are checked for their shape only: a number sent for a string is a 400, not a string
    // (the value rules are the domain's, and answer with its own exception).
    // The request's id is its trace: the one it came with when the server keeps it (`acceptedTraceId`), a new one otherwise.
    this.fastify = Fastify({
      logger: false,
      ajv: { customOptions: { coerceTypes: false } },
      requestIdHeader: false,
      genReqId: request => acceptedTraceId(request.headers['x-trace-id']) ?? uuidv4(),
      // A hop count believes that many proxies, nearest first, as proxy-addr reads a number.
      ...(trustProxy !== undefined
        ? { trustProxy: typeof trustProxy === 'number' ? (_: string, hop: number) => hop < trustProxy : trustProxy }
        : {}),
    });

    // Every request is timed by its route's template and status, before any route is registered (ADR 211).
    metrics?.metrics.observeRequests(this.fastify);
    // The security headers and the trace, on every answer, set first: a refusal of a hook below carries them too.
    this.fastify.addHook('onRequest', async (request, reply) => {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) reply.raw.setHeader(name, value);
      reply.raw.setHeader('x-trace-id', request.id);
    });

    // Anonymous until the authentication says otherwise; without one, anonymous throughout.
    // A refusal of the authentication's own (a revoked client) is answered at once, under its name; so is an agent's token
    // on a route of the API, which is not served to agents yet (ADR 104, ADR 105).
    // Sent serialised already: the route's own response schema, which knows nothing of these refusals, would drop the name.
    this.fastify.addHook('onRequest', async (request, reply) => {
      request.auth = ANONYMOUS;
      const refused = await authenticate?.(request, command => this.runForAuthentication(request, command));
      const refusal = refused
        ? { status: refused.status, body: { error: refused.error, message: refused.message } }
        : request.agent && servesTheApi(request, apiPrefix)
          ? { status: 403, body: DELEGATED_TOKEN_NOT_ACCEPTED }
          : undefined;
      if (refusal) return reply.code(refusal.status).type('application/json').send(JSON.stringify(refusal.body));
    });

    // The limits (ADR 158), once the caller is known: a signed-in caller counts by account where the limit says so, anyone else
    // by address. Counted in the store the limits name (the database, ADR 159), else in this process; a request over its limit is
    // answered 429 with Retry-After.
    if (rateLimits) {
      const limitOf = new WeakMap<FastifyRequest, RateLimit | undefined>();
      const limit = (request: FastifyRequest) => {
        if (!limitOf.has(request)) limitOf.set(request, rateLimits.limitOf(request));
        return limitOf.get(request);
      };
      this.fastify.register(fastifyRateLimit, {
        global: false,
        timeWindow: rateLimits.windowMs,
        ...(rateLimits.store ? { store: rateLimits.store } : {}),
        keyGenerator: request => {
          const { bucket = 'none', byAccount = false } = limit(request) ?? {};
          const who = byAccount && request.auth?.subjectId ? `account:${request.auth.subjectId}` : `ip:${request.ip}`;
          return `${bucket}|${who}`;
        },
        max: request => limit(request)?.max ?? Number.MAX_SAFE_INTEGER,
        allowList: request => limit(request) === undefined,
        errorResponseBuilder: (_request, context) => new TooManyRequests(Math.max(1, Math.ceil(context.ttl / 1000))),
      });
      let limiter: ReturnType<FastifyInstance['rateLimit']> | undefined;
      this.fastify.addHook('onRequest', async (request, reply) => {
        limiter ??= this.fastify.rateLimit();
        await limiter.call(this.fastify, request, reply);
      });
    }

    // A resource server says where its tokens come from (ADR 103): the document at its well-known
    // paths, and its URL on every 401, whoever answered it.
    if (protectedResource) {
      serveProtectedResource(this.fastify, protectedResource);
      this.fastify.addHook('onSend', async (_request, reply) => {
        if (reply.statusCode !== 401 || reply.hasHeader('www-authenticate')) return;
        reply.header('www-authenticate', wwwAuthenticate(protectedResourceMetadataUrl(protectedResource.resource)));
      });
    }

    // One execution context per request: its trace, its caller, and its own unit of work.
    // A unit of work is a request-scoped thing; sharing one instance across requests would
    // make concurrent commands join each other's transaction.
    this.fastify.addHook('preHandler', (request, _reply, done) => {
      const traceId = request.id;

      // The administrator acting as the subject, when the token is an acting session's (ADR 125): named beside the caller, for the record.
      request.executionContext = this.executionContext(traceId, {
        subjectId: request.auth.subjectId,
        role: request.auth.role,
        ...(request.auth.actingAdministratorId ? { actingAdministratorId: request.auth.actingAdministratorId } : {}),
      });

      done();
    });

    // Who reaches a command is said once, on its handler, and refused here, at once (ADR 53): every
    // route a client asks for a command on goes through one of these two, never through the bus.
    // (The provider's webhook answers the provider's protocol, not a client's: its handlers are
    // `anonymous`, and it answers 200 or 500 itself.)
    const acceptCommand = this.acceptCommand.bind(this);
    const awaitCommand = this.awaitCommand.bind(this);
    this.fastify.decorateReply('acceptCommand', function (this: FastifyReply, command: CommandEvent<unknown>) {
      return acceptCommand(this.request, this, command);
    });
    this.fastify.decorateReply(
      'awaitCommand',
      function (this: FastifyReply, command: CommandEvent<unknown>, options?: AwaitCommandOptions) {
        return awaitCommand(this.request, this, command, options);
      },
    );

    // An HTMX answer is an HTML fragment; Fastify would label a string text/plain.
    this.fastify.addHook('onSend', async (request, reply, payload) => {
      const contentType = String(reply.getHeader('content-type') ?? '');
      if (formatOf(request) === 'htmx' && typeof payload === 'string' && contentType.startsWith('text/plain')) {
        reply.type('text/html; charset=utf-8');
      }
      return payload;
    });
    // The front end is a client like any other, served from wherever: a page on another origin
    // calls the API with a bearer token, never a cookie, and CORS lets it, for the origins given.
    if (webOrigins.length > 0) {
      this.fastify.register(fastifyCors, {
        origin: webOrigins,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: [
          'authorization',
          'content-type',
          'hx-request',
          'hx-target',
          'hx-trigger',
          'hx-current-url',
          'hx-boosted',
          'hx-push-url',
          // The MCP endpoint's (ADR 105): a browser-based client sends and reads them.
          'mcp-session-id',
          'mcp-protocol-version',
        ],
        exposedHeaders: ['x-trace-id', 'mcp-session-id', 'mcp-protocol-version'],
      });
    }
    // Only programming errors, schema violations and the limits get here: expected failures are Results. A 5xx says the
    // server failed and names the trace, never what failed inside it (ADR 158): that is logged, under the same trace.
    this.fastify.setErrorHandler((error: FastifyError | TooManyRequests, request, reply) => {
      const format = request.headers['hx-request'] ? 'htmx' : 'json';
      const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
      if (error instanceof TooManyRequests) {
        reply.header('retry-after', String(error.retryAfterSeconds));
        return format === 'htmx'
          ? reply
              .code(429)
              .type('text/html; charset=utf-8')
              .send(`<div>${escapeHtml(error.message)}</div>`)
          : reply.code(429).send(error.body);
      }
      if (status >= 500) {
        // The path alone: a query string may carry a token or an address (hardening PR 17).
        this.logger.error('The request failed', error, { traceId: request.id, url: request.url.split('?')[0] });
        const message = 'The server failed to answer this request';
        return format === 'htmx'
          ? reply
              .code(status)
              .type('text/html; charset=utf-8')
              .send(`<div>${escapeHtml(message)} (trace ${escapeHtml(request.id)})</div>`)
          : reply.code(status).send({ error: 'InternalServerError', message, traceId: request.id });
      }
      if (format === 'htmx') {
        return reply
          .code(status)
          .type('text/html; charset=utf-8')
          .send(`<div>${escapeHtml(error.message)}</div>`);
      }
      return reply.code(status).send(error);
    });
  }

  /** A context's routes, under `/<apiPrefix><prefix>`; `/` serves them at the prefix itself. */
  registerRoutes<Options extends FastifyPluginOptions>(
    prefix: string,
    routes: FastifyPluginCallback<Options>,
    options: Options,
  ): this {
    this.fastify.register(routes, {
      prefix: prefix === '/' ? `/${this.apiPrefix}` : `/${this.apiPrefix}${prefix}`,
      ...options,
    });
    return this;
  }

  /**
   * Whether the request's caller may reach the command: a signed-in one always, an anonymous one
   * only when the command's handler is marked `anonymous` (ADR 53). What a signed-in caller may do
   * with it is the handler's guard's and the aggregate's, when the command runs.
   */
  mayReach(request: FastifyRequest, command: CommandEvent<unknown>): boolean {
    if (request.auth.subjectId) return true;
    const handler = this.commandHandlerOf(command);
    return handler !== undefined && CommandHandler.isAnonymous(handler);
  }

  /**
   * A command whose outcome is read later: a caller who may not reach it is answered `401` at once
   * and nothing is published; otherwise it is published and answered `202 { operationId }`, and the
   * outcome is read at `GET /operations/:id`. A command the bus stores (ADR 219) is answered once it
   * is stored: a `202` promises an outcome, which a stop of this process no longer takes away. And once its operation's first record
   * is stored, so that the client's next request finds it on whichever copy of the API it reaches (ADR 220).
   */
  async acceptCommand(
    request: FastifyRequest,
    reply: FastifyReply,
    command: CommandEvent<unknown>,
  ): Promise<FastifyReply> {
    if (!this.mayReach(request, command)) return reply.code(401).send(AUTHENTICATION_REQUIRED);

    const { eventBus } = request.executionContext;
    const operation = eventBus.publish(command, request.executionContext);
    await operation.stored;
    // And its operation recorded, so that the client's next request finds it on whichever copy it reaches (ADR 220).
    await eventBus.recorded?.(operation.id);
    return reply.code(202).send({ operationId: operation.id });
  }

  /**
   * A command answered at once: a caller who may not reach it is answered `401` at once and
   * nothing is published; otherwise it is published and its outcome waited for. A success answers
   * `status` (200 by default) with `present(result)` (the result itself by default); a refusal
   * answers a `4xx` named by the rule that refused it, `{ error: "<NAME>", message }`, as request 1
   * says. Past the deadline the operation is still the answer, `202 { operationId }`, followed like
   * any other.
   */
  async awaitCommand(
    request: FastifyRequest,
    reply: FastifyReply,
    command: CommandEvent<unknown>,
    { status = 200, present = result => result, timeoutMs }: AwaitCommandOptions = {},
  ): Promise<FastifyReply> {
    if (!this.mayReach(request, command)) return reply.code(401).send(AUTHENTICATION_REQUIRED);

    const operation = await awaitOperation(
      request.executionContext.eventBus.publish(command, request.executionContext),
      timeoutMs === undefined ? {} : { timeoutMs },
    );
    if (operation.status === OperationStatus.SUCCESS) {
      const result = operation.result?.isSuccess() ? operation.result.data : undefined;
      const body = await present(result);
      return body === undefined ? reply.code(status).send() : reply.code(status).send(body);
    }
    if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) {
      const error = operation.result.error;
      // A stray throw is a programming error, not a refusal: the server failed (DOMAIN-RESULT).
      if (!Exception.isException(error)) return reply.code(500).send({ message: 'The command failed' });
      return reply.code(REFUSAL_STATUS[error.type] ?? 422).send({ error: error.type, message: error.message });
    }
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Listens. Port 0 asks the OS for a free one (tests); `address` then says which. */

  /**
   * A command the authentication runs before anyone is signed in (ADR 103): published in an
   * anonymous context under the request's trace, its outcome waited for as `awaitCommand` waits.
   * Only a command its handler marks `anonymous` may be run this way, as from a route.
   */
  private async runForAuthentication(
    request: FastifyRequest,
    command: CommandEvent<unknown>,
  ): Promise<IResult<unknown> | undefined> {
    const handler = this.commandHandlerOf(command);
    if (handler === undefined || !CommandHandler.isAnonymous(handler)) return undefined;
    const context = this.executionContext(request.id);
    const operation = await awaitOperation(context.eventBus.publish(command, context));
    return operation.result ?? undefined;
  }

  /**
   * A context of its own, as each request gets one: its trace, its caller, the bus, the logger,
   * and a unit of work of its own. Whatever runs work outside a request runs it in one too, the
   * composition root's relay at start first (ADR 24): a reaction it delivers then runs in a
   * transaction of its own, and what it tells goes through the outbox under the entry's id, as
   * after a request (ADR 30). With no unit of work, the reaction would run with no transaction
   * and publish straight to the bus under a fresh id, which no subscriber can recognise again.
   */
  executionContext(traceId: string, auth: ExecutionContextOptions['auth'] = {}): ExecutionContext {
    return new ExecutionContext({
      traceId,
      auth,
      eventBus: this.getEventBus(),
      unitOfWork: this.#unitOfWork(),
      logger: this.logger,
    });
  }
  async start(port: number = this.port): Promise<void> {
    await this.fastify.listen({ port, host: this.host });
    await this.fastify.ready();
    this.logger.info(`Listening on ${this.address}`);
    if (this.#metrics) {
      this.#metricsServer = await this.#metrics.metrics.serve(this.#metrics.port, this.host);
      this.logger.info(`Metrics at ${this.metricsAddress}${METRICS_PATH}`);
    }
  }

  async stop(): Promise<void> {
    const metrics = this.#metricsServer;
    this.#metricsServer = undefined;
    // Prometheus keeps its connection open between scrapes: it is closed, not waited for.
    if (metrics) await new Promise(resolve => (metrics.close(resolve), metrics.closeAllConnections()));
    await this.fastify.close();
  }

  /** Where the metrics are served while the API listens (ADR 211); none when it measures nothing. */
  get metricsAddress(): string | undefined {
    return this.#metricsServer ? addressOf(this.#metricsServer) : undefined;
  }

  #stopping = false;

  /** Says the process stops (ADR 200): its readiness answers 503 from now on, while it still answers the requests it gets. */
  beginStopping(): void {
    this.#stopping = true;
  }

  get stopping(): boolean {
    return this.#stopping;
  }

  get address(): string {
    const { address, port } = this.fastify.server.address() as AddressInfo;
    return `http://${address}:${port}`;
  }
}
