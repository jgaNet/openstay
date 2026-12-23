/**
 * The reference journeys of the MCP benchmark (hardening plan, section H): nine things a person asks an assistant to do on Akoste,
 * each played through the real MCP server over Streamable HTTP, as a client calls it, with the tools a careful assistant would call
 * and in that order — no model chooses them here (tools/mcp-benchmark/model.ts lets one choose). For each journey it records every
 * call (the tool, how long it took, whether it was refused and by which rule), and holds three things:
 * - it reaches its end: what the person asked for is done, and the read that follows says so;
 * - each wrong call it makes on purpose (a payment without an approval, impossible dates, another person's booking) is refused by
 *   the rule that should refuse it, by its name;
 * - a lost answer is recovered: asking again what was already done (the same approval, the same quote, the same booking) answers
 *   the same thing, and runs nothing twice.
 *
 * The application runs on a database of its own, against a fake of the payment provider (nothing reaches Stripe) and a stand-in of
 * the authorization server whose tokens say who they are (`delegated:<subject>:<email>:<client>:<scopes>`), as the HTTP suite has.
 * The approvals are granted on Akoste's own API, with the person's session, as the person does on Akoste's page.
 */
import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { systemClock } from '@Architecture/Infrastructure/Clock/SystemClock';
import { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { refusalOf } from '@Bootstrap/Mcp/AkosteMcpServer';

/** The machine's time: the benchmark runs beside the application, as a client does, and reads the time a client reads. */
const now = () => systemClock().getTime();

const PROVIDER_KEY = 'sk_test_mcp_benchmark';
const WEBHOOK_SECRET = 'whsec_test_mcp_benchmark';
const ISSUER = 'https://tenant.example.auth0.com/';
const RESOURCE = 'https://api.akoste.example/mcp';
const PASSWORD = 'a-long-benchmark-password';

const TRAVELLER_SCOPES = [
  'profile:read',
  'profile:write',
  'booking:read',
  'booking:write',
  'payment:read',
  'payment:write',
];
const HOST_SCOPES = [...TRAVELLER_SCOPES, 'accommodation:read', 'accommodation:write'];

/** One call of a tool, as the journey made it. */
export type Call = { tool: string; ms: number; refused: string | null; expected: string | null };

export type JourneyResult = {
  key: string;
  title: string;
  success: boolean;
  /** Why the journey did not reach its end, when it did not. */
  failure: string | null;
  calls: Call[];
  ms: number;
  /** The wrong calls made on purpose, and how many were refused by the rule expected. */
  refusals: { expected: number; matched: number };
  /** The lost answers asked again, and how many answered the same thing. */
  recoveries: { tried: number; same: number };
  /** The requests the payment provider received during the journey. */
  providerRequests: number;
};

/** The application under the benchmark, and what the journeys need to reach it. */
export type BenchmarkApplication = {
  app: FastifyApplication;
  api: string;
  endpoint: URL;
  providerRequests(): number;
  /** Sends the provider's webhook that says a payment of the booking succeeded, signed as the provider signs it. */
  paid(bookingId: string, amount: number): Promise<void>;
  stop(): Promise<void>;
};

type Logger = {
  info(): void;
  debug(): void;
  warn(message: string): void;
  error(message: string, meta?: unknown): void;
};
const quiet: Logger = {
  info: () => undefined,
  debug: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Akoste on a database of its own, its payment provider faked and its tokens stood in for. */
export async function startBenchmarkApplication(
  options: { databaseUrl?: string; logger?: Logger } = {},
): Promise<BenchmarkApplication> {
  let requests = 0;
  let counter = 0;
  const payments = new Map<string, string>();
  const provider: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });
      requests += 1;
      counter += 1;
      const body = (raw ? JSON.parse(raw) : {}) as { amount?: number; reference?: string; payment?: string };
      if (request.url?.startsWith('/refunds')) {
        return send(201, { id: `re_${counter}`, payment: body.payment, amount: body.amount, status: 'succeeded' });
      }
      if (request.url?.startsWith('/accounts')) {
        return send(201, {
          id: `acct_${counter}`,
          status: 'pending',
          onboardingUrl: `https://provider.test/onboard/${counter}`,
        });
      }
      const id = `pay_${counter}`;
      if (body.reference) payments.set(body.reference, id);
      return send(201, {
        id,
        amount: body.amount,
        reference: body.reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/${id}`,
      });
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  const providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;

  const codes: string[] = [];
  const app = await createApplication({
    databaseUrl: options.databaseUrl ?? (await createEphemeralUrl()),
    logger: options.logger ?? quiet,
    rateLimits: false,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    emailVerificationCodes: { propose: () => codes.shift() ?? '000000' },
    delegatedTokens: {
      async verify(token: string) {
        const [kind, subject, email, client, ...scopes] = token.split(':');
        if (kind !== 'delegated' || !subject) return null;
        return {
          issuer: ISSUER,
          subject,
          email: email || null,
          emailVerified: true,
          clientId: client || 'benchmark',
          scopes: scopes.join(':').split(',').filter(Boolean),
          expiresAt: new Date(now() + 3600_000),
          tokenId: null,
        };
      },
    },
    authorizationServerDomain: 'tenant.example.auth0.com',
    mcpResource: RESOURCE,
  });
  await app.start(0);
  verificationCodes = codes;
  const api = `${app.address}/${app.apiPrefix}`;
  return {
    app,
    api,
    endpoint: new URL(`${app.address}/mcp`),
    providerRequests: () => requests,
    async paid(bookingId, amount) {
      const raw = JSON.stringify({
        id: `evt_paid_${bookingId}`,
        type: 'payment.succeeded',
        created: Math.floor(now() / 1000),
        data: { id: payments.get(bookingId) ?? `pay_${bookingId}`, amount, fee: 0, reference: bookingId },
      });
      const at = Math.floor(now() / 1000);
      const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${at}.${raw}`).digest('hex');
      const response = await fetch(`${api}/payments/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'provider-signature': `t=${at},v1=${v1}` },
        body: raw,
      });
      if (response.status !== 200) throw new Error(`The payment webhook answered ${response.status}`);
    },
    async stop() {
      await app.stop();
      await new Promise<void>(resolve => provider.close(() => resolve()));
    },
  };
}

let verificationCodes: string[] = [];

// ---------------------------------------------------------------------------------------------------------------------------
// The REST side: what the journeys stand on (people, listings, bookings), made before the calls that are measured.

type Settled = { status: string; result?: Record<string, unknown> & { id?: string }; error?: string };

const rest = (env: BenchmarkApplication) => {
  const request = (method: string, path: string, body?: unknown, token?: string) =>
    fetch(`${env.api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  const settled = async (operationId: string, token?: string): Promise<Settled> => {
    for (const until = performance.now() + 30_000; performance.now() < until;) {
      const record = (await (await request('GET', `/operations/${operationId}`, undefined, token)).json()) as Settled;
      if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error(`The operation ${operationId} never ended`);
  };
  const command = async (method: string, path: string, body: unknown, token: string): Promise<Settled> => {
    const accepted = await request(method, path, body, token);
    if (accepted.status !== 202)
      throw new Error(`${method} ${path} answered ${accepted.status}: ${await accepted.text()}`);
    const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
    if (record.status !== 'SUCCESS') throw new Error(`${method} ${path} ended ${record.status}: ${record.error ?? ''}`);
    return record;
  };
  const read = async <T>(path: string, token: string): Promise<T> => {
    const response = await request('GET', path, undefined, token);
    if (response.status !== 200) throw new Error(`GET ${path} answered ${response.status}`);
    return (await response.json()) as T;
  };
  return { request, settled, command, read };
};

export type Person = { id: string; email: string; token: string; agent: string };

async function person(env: BenchmarkApplication, email: string, roles: string[], scopes: string[]): Promise<Person> {
  const { request, settled, command, read } = rest(env);
  const accepted = await request('POST', '/accounts', { email, password: PASSWORD, roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const { token } = (await (await request('POST', '/accounts/login', { email, password: PASSWORD })).json()) as {
    token: string;
  };
  // The address verified: an assistant's token is linked to the account its verified address names (ADR 103).
  verificationCodes.push('424242');
  await command('POST', '/accounts/me/email/verify-request', {}, token);
  await command('POST', '/accounts/me/email/verify', { code: '424242' }, token);
  const { id } = await read<{ id: string }>('/accounts/me', token);
  const agent = `delegated:auth0|${id}:${email}:benchmark-assistant:${scopes.join(',')}`;
  return { id, email, token, agent };
}

/** What every journey of a round stands on: a host with three listings in a town of their own, a traveller, a stranger. */
export type Seed = {
  city: string;
  host: Person;
  traveller: Person;
  stranger: Person;
  listings: { seaside: string; garden: string; onRequest: string };
};

let rounds = 0;

export async function seed(env: BenchmarkApplication): Promise<Seed> {
  const { command } = rest(env);
  const label = `${now().toString(36)}-${++rounds}`;
  const city = `Benchville-${label}`;
  const host = await person(env, `bench-host-${label}@example.com`, ['host'], HOST_SCOPES);
  const traveller = await person(env, `bench-traveller-${label}@example.com`, ['traveller'], TRAVELLER_SCOPES);
  const stranger = await person(env, `bench-stranger-${label}@example.com`, ['traveller'], TRAVELLER_SCOPES);
  const listing = async (title: string, nightlyPrice: number) => {
    const id = (
      await command(
        'POST',
        '/listings',
        { title, city, capacity: 4, nightlyPrice, cleaningFee: 2000, cancellationPolicy: 'flexible' },
        host.token,
      )
    ).result!.id as string;
    await command('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  };
  const seaside = await listing('The house by the sea', 12000);
  const garden = await listing('The flat with a garden', 9000);
  const onRequest = await listing('The barn, on request', 8000);
  await command('PUT', `/listings/${onRequest}/booking-mode`, { mode: 'request' }, host.token);
  return { city, host, traveller, stranger, listings: { seaside, garden, onRequest } };
}

// ---------------------------------------------------------------------------------------------------------------------------
// The MCP side: a client per person, and a recorder of its calls.

type ToolResult = { isError?: boolean; content?: unknown[]; structuredContent?: unknown };

class JourneyFailed extends Error {}

/** The calls of one journey, as they are made: each timed, each refusal named, each wrong call held to the rule expected. */
export class Recorder {
  readonly calls: Call[] = [];
  readonly recoveries = { tried: 0, same: 0 };

  /** A client of the person's assistant over the HTTP endpoint, whose calls are recorded. */
  async client(env: BenchmarkApplication, who: Person): Promise<Assistant> {
    const client = new Client({ name: 'akoste-mcp-benchmark', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(env.endpoint, {
        requestInit: { headers: { authorization: `Bearer ${who.agent}` } },
      }),
    );
    return new Assistant(client, this);
  }

  record(call: Call) {
    this.calls.push(call);
  }

  /** A lost answer asked again: `same` says whether it answered what the first answer did. */
  recovered(same: boolean) {
    this.recoveries.tried += 1;
    if (same) this.recoveries.same += 1;
    if (!same) throw new JourneyFailed('A lost answer asked again answered something else');
  }
}

export class Assistant {
  constructor(
    readonly client: Client,
    private readonly recorder: Recorder,
  ) {}

  private async timed(tool: string, args: Record<string, unknown>, expected: string | null): Promise<ToolResult> {
    const started = performance.now();
    const result = (await this.client.callTool({ name: tool, arguments: args })) as ToolResult;
    const ms = performance.now() - started;
    const refused = result.isError ? String(refusalOf(result)?.error ?? 'Unnamed') : null;
    this.recorder.record({ tool, ms, refused, expected });
    return result;
  }

  /** A call that must succeed: its structured answer. */
  async call<T = Record<string, unknown>>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
    const result = await this.timed(tool, args, null);
    if (result.isError) {
      throw new JourneyFailed(`${tool} was refused: ${JSON.stringify(refusalOf(result))}`);
    }
    return result.structuredContent as T;
  }

  /** A wrong call made on purpose: it must be refused by `rule`. */
  async refused(tool: string, args: Record<string, unknown>, rule: string): Promise<void> {
    await this.timed(tool, args, rule);
  }

  close() {
    return this.client.close();
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// The journeys.

/** What a journey is played in: the application, the round's people and listings, its recorder, and its days. */
export type Context = {
  env: BenchmarkApplication;
  seed: Seed;
  recorder: Recorder;
  day(offset: number): string;
  round: number;
};

/** What a journey's preparation made on the API before the assistant's first call: bookings, a trip, the nights asked for. */
export type Prepared = {
  /** The first night the journey asks for, and the night it leaves. */
  checkIn: string;
  checkOut: string;
  /** The booking the journey stands on, when it stands on one. */
  bookingId?: string;
  /** Its total, when the journey needs it. */
  total?: number;
  /** The trip and its stage, when the journey stands on one. */
  tripId?: string;
  stageId?: string;
};

export type Journey = {
  key: string;
  title: string;
  /** Whose assistant plays it. */
  actor: 'traveller' | 'host';
  /**
   * The tools that prove the journey's outcome: each must have been called and answered, not refused, for the journey to count as
   * reached when a model chooses the tools.
   */
  essential: string[];
  /** What the person asks, in their words: what a model is handed in tools/mcp-benchmark/model.ts. */
  task: (seed: Seed, day: (offset: number) => string, prepared: Prepared) => string;
  /** The API's part: what the journey stands on, made before the assistant's first call, neither timed nor recorded. */
  prepare(context: Context): Promise<Prepared>;
  /** The assistant's part: its calls, in order, recorded. */
  run(context: Context, prepared: Prepared): Promise<void>;
};

type Approval = { id: string; status: string; result?: unknown; error?: unknown };
type Quote = { id: string; digest: string; validUntil: string; total: number };
type Booking = { id: string; status: string; digest: string; total: number };

const inHalfAnHour = () => new Date(now() + 1800_000).toISOString();

/** The person grants the approval on Akoste, with their own session, as on Akoste's page. */
export async function grant(env: BenchmarkApplication, who: Person, approvalId: string): Promise<void> {
  await rest(env).command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, who.token);
}

/** Asks the person's approval, the person grants it on Akoste while the assistant waits, and the wait answers it executed. */
async function approved(
  context: Context,
  assistant: Assistant,
  who: Person,
  operation: string,
  intentionId: string,
  digest: string,
): Promise<Approval> {
  const asked = await assistant.call<Approval>('request_approval', {
    operation,
    intentionId,
    digest,
    expiresAt: inHalfAnHour(),
  });
  const waiting = assistant.call<Approval>('wait_for_approval', { approvalId: asked.id, timeoutSeconds: 20 });
  await grant(context.env, who, asked.id);
  const answered = await waiting;
  if (answered.status !== 'executed') {
    throw new JourneyFailed(`${operation}'s approval ended ${answered.status}: ${JSON.stringify(answered.error)}`);
  }
  // The answer to the wait lost: the assistant reads the approval again, and it says the same.
  const again = await assistant.call<Approval>('get_approval', { approvalId: asked.id });
  context.recorder.recovered(again.status === 'executed' && again.id === asked.id);
  return answered;
}

/** Each round and each journey asks for nights of its own: no two of one run ask for the same ones. */
const window = (round: number, journey: number) => 40 + round * 120 + journey * 12;

/** The nights of the journey, and a booking of the traveller's for them, made on the API. */
async function nights(context: Context, journey: number, length: number, listingId?: string): Promise<Prepared> {
  const start = window(context.round, journey);
  const prepared: Prepared = { checkIn: context.day(start), checkOut: context.day(start + length) };
  if (!listingId) return prepared;
  const { command, read } = rest(context.env);
  const traveller = context.seed.traveller.token;
  const quoteId = (
    await command(
      'POST',
      '/quotes',
      { listingId, checkIn: prepared.checkIn, checkOut: prepared.checkOut, guests: 2 },
      traveller,
    )
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = await read<{ total: number }>(`/bookings/${bookingId}`, traveller);
  return { ...prepared, bookingId, total };
}

const plusDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};

export const JOURNEYS: Journey[] = [
  {
    key: 'find',
    title: 'Trouver',
    actor: 'traveller',
    essential: ['search_accommodations'],
    task: (s, _, p) =>
      `Je cherche un logement à ${s.city} pour deux personnes, trois nuits à partir du ${p.checkIn}, et dis-moi aussi quelles dates des dix jours qui suivent sont libres.`,
    prepare: context => nights(context, 0, 3),
    async run(context, p) {
      const { seed: s, recorder } = context;
      const assistant = await recorder.client(context.env, s.traveller);
      try {
        const found = await assistant.call<{ listings: { id: string }[] }>('search_accommodations', {
          city: s.city,
          checkIn: p.checkIn,
          checkOut: p.checkOut,
          guests: '2',
        });
        if (found.listings.length !== 3)
          throw new JourneyFailed(`search_accommodations found ${found.listings.length}`);
        const flexible = await assistant.call<{ listings: { id: string }[] }>('search_flexible_dates', {
          city: s.city,
          from: p.checkIn,
          to: plusDays(p.checkIn, 10),
          nights: 3,
        });
        if (flexible.listings.length === 0) throw new JourneyFailed('search_flexible_dates found nothing');
        await assistant.refused('search_places', { places: [{ label: 'nowhere' }] }, 'InvalidPlace');
        const places = await assistant.call<{ places: { found: number }[] }>('search_places', {
          places: [{ city: s.city }],
          guests: '2',
        });
        if (places.places[0]?.found !== 3) throw new JourneyFailed('search_places did not find the town');
      } finally {
        await assistant.close();
      }
    },
  },
  {
    key: 'compare',
    title: 'Comparer',
    actor: 'traveller',
    essential: ['show_comparison'],
    task: (s, _, p) =>
      `Compare la maison au bord de la mer et l'appartement avec jardin à ${s.city} pour deux personnes, du ${p.checkIn} au ${p.checkOut}.`,
    prepare: context => nights(context, 1, 3),
    async run(context, p) {
      const { seed: s, recorder } = context;
      const assistant = await recorder.client(context.env, s.traveller);
      try {
        const compared = await assistant.call<{ listings?: unknown[]; rows?: unknown[] }>('show_comparison', {
          listingIds: [s.listings.seaside, s.listings.garden],
          checkIn: p.checkIn,
          checkOut: p.checkOut,
          guests: '2',
        });
        const shown = compared.listings ?? compared.rows ?? [];
        if (shown.length !== 2) throw new JourneyFailed(`show_comparison showed ${shown.length}`);
        await assistant.refused(
          'check_availability',
          { listingId: s.listings.seaside, from: p.checkOut, to: p.checkIn },
          'InvalidNightRange',
        );
        await assistant.call('check_availability', { listingId: s.listings.seaside, from: p.checkIn, to: p.checkOut });
      } finally {
        await assistant.close();
      }
    },
  },
  {
    key: 'quote',
    title: 'Devis',
    actor: 'traveller',
    essential: ['create_booking_quote'],
    task: (s, _, p) =>
      `Fais-moi un devis pour la maison au bord de la mer à ${s.city}, du ${p.checkIn} au ${p.checkOut}, pour deux.`,
    prepare: context => nights(context, 2, 3),
    async run(context, p) {
      const { seed: s, recorder } = context;
      const assistant = await recorder.client(context.env, s.traveller);
      try {
        await assistant.refused(
          'create_booking_quote',
          { listingId: s.listings.seaside, checkIn: p.checkOut, checkOut: p.checkIn, guests: 2 },
          'NoNight',
        );
        const quote = await assistant.call<Quote>('create_booking_quote', {
          listingId: s.listings.seaside,
          checkIn: p.checkIn,
          checkOut: p.checkOut,
          guests: 2,
        });
        if (!(quote.total > 0)) throw new JourneyFailed('The quote has no total');
        // The quote's answer lost: reading it again answers the same quote, unchanged.
        const again = await assistant.call<Quote>('get_quote', { quoteId: quote.id });
        recorder.recovered(again.id === quote.id && again.digest === quote.digest && again.total === quote.total);
      } finally {
        await assistant.close();
      }
    },
  },
  {
    key: 'book',
    title: 'Réservation approuvée',
    actor: 'traveller',
    essential: ['create_booking_quote', 'request_approval', 'wait_for_approval', 'confirm_booking'],
    task: (s, _, p) =>
      `Réserve l'appartement avec jardin à ${s.city} du ${p.checkIn} au ${p.checkOut} pour deux personnes ; je donnerai mon accord.`,
    prepare: context => nights(context, 3, 3),
    async run(context, p) {
      const { seed: s, recorder } = context;
      const assistant = await recorder.client(context.env, s.traveller);
      try {
        const quote = await assistant.call<Quote>('create_booking_quote', {
          listingId: s.listings.garden,
          checkIn: p.checkIn,
          checkOut: p.checkOut,
          guests: 2,
        });
        await assistant.refused('confirm_booking', { quoteId: quote.id }, 'ApprovalRequired');
        const approval = await approved(context, assistant, s.traveller, 'BookStay', quote.id, quote.digest);
        const booking = await assistant.call<Booking>('confirm_booking', {
          quoteId: quote.id,
          approvalId: approval.id,
          idempotencyKey: `bench-${quote.id}`,
        });
        if (booking.status !== 'confirmed') throw new JourneyFailed(`The booking is ${booking.status}`);
        // The booking's answer lost: the same call answers the same booking, and books nothing more.
        const again = await assistant.call<Booking>('confirm_booking', {
          quoteId: quote.id,
          approvalId: approval.id,
          idempotencyKey: `bench-${quote.id}`,
        });
        const mine = await assistant.call<{ items: { id: string }[] }>('get_my_bookings');
        recorder.recovered(again.id === booking.id && mine.items.filter(each => each.id === booking.id).length === 1);
        // Another person's assistant does not find it.
        const stranger = await recorder.client(context.env, s.stranger);
        try {
          await stranger.refused('get_booking', { bookingId: booking.id }, 'NotFound');
        } finally {
          await stranger.close();
        }
      } finally {
        await assistant.close();
      }
    },
  },
  {
    key: 'pay',
    title: 'Paiement',
    actor: 'traveller',
    essential: ['request_approval', 'wait_for_approval', 'pay_booking'],
    task: (s, _, p) =>
      `Paie ma réservation de la maison au bord de la mer à ${s.city}, du ${p.checkIn} au ${p.checkOut} ; je donnerai mon accord.`,
    prepare: context => nights(context, 4, 2, context.seed.listings.seaside),
    async run(context, p) {
      const { seed: s, recorder, env } = context;
      const bookingId = p.bookingId!;
      const assistant = await recorder.client(env, s.traveller);
      try {
        const payment = await assistant.call<{ status: string; digest: string }>('get_booking_payment', { bookingId });
        if (payment.status !== 'due') throw new JourneyFailed(`The payment is ${payment.status}`);
        await assistant.refused('pay_booking', { bookingId }, 'ApprovalRequired');
        const before = env.providerRequests();
        const approval = await approved(context, assistant, s.traveller, 'PayBooking', bookingId, payment.digest);
        const started = await assistant.call('pay_booking', { bookingId, approvalId: approval.id });
        // The payment's answer lost: the same call answers the same page to pay on, and asks the provider nothing more.
        const asked = env.providerRequests() - before;
        const again = await assistant.call('pay_booking', { bookingId, approvalId: approval.id });
        recorder.recovered(
          JSON.stringify(again) === JSON.stringify(started) && env.providerRequests() - before === asked && asked === 1,
        );
      } finally {
        await assistant.close();
      }
    },
  },
  {
    key: 'cancel',
    title: 'Annulation et remboursement',
    actor: 'traveller',
    essential: ['request_approval', 'wait_for_approval', 'cancel_booking'],
    task: (s, _, p) =>
      `Annule ma réservation payée de l'appartement avec jardin à ${s.city}, du ${p.checkIn} au ${p.checkOut}, et dis-moi ce qui me sera remboursé ; je donnerai mon accord.`,
    async prepare(context) {
      const { env, seed: s } = context;
      const prepared = await nights(context, 5, 2, s.listings.garden);
      const { command, read } = rest(env);
      await command('POST', `/bookings/${prepared.bookingId}/pay`, undefined, s.traveller.token);
      await env.paid(prepared.bookingId!, prepared.total!);
      for (const until = performance.now() + 15_000; performance.now() < until;) {
        const payment = await read<{ status: string }>(`/bookings/${prepared.bookingId}/payment`, s.traveller.token);
        if (payment.status === 'paid') return prepared;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw new JourneyFailed('The booking was never paid');
    },
    async run(context, p) {
      const { seed: s, recorder, env } = context;
      const bookingId = p.bookingId!;
      const host = await recorder.client(env, s.host);
      const assistant = await recorder.client(env, s.traveller);
      try {
        // The host may refund part of it, never more than was paid.
        await host.refused('preview_refund', { bookingId, amount: p.total! + 1 }, 'RefundExceedsPaid');
        const booking = await assistant.call<Booking>('get_booking', { bookingId });
        await assistant.refused('cancel_booking', { bookingId }, 'ApprovalRequired');
        const approval = await approved(context, assistant, s.traveller, 'CancelBooking', bookingId, booking.digest);
        const cancelled = await assistant.call<Booking>('cancel_booking', { bookingId, approvalId: approval.id });
        if (cancelled.status !== 'cancelled') throw new JourneyFailed(`The booking is ${cancelled.status}`);
        // Cancelled long before the stay under a flexible policy: the whole payment is owed back to the traveller.
        const payment = await assistant.call<{ refund?: { amount: number; status: string } }>('get_booking_payment', {
          bookingId,
        });
        if (payment.refund?.amount !== p.total) {
          throw new JourneyFailed(`The refund owed is ${JSON.stringify(payment.refund)}, not ${p.total}`);
        }
      } finally {
        await assistant.close();
        await host.close();
      }
    },
  },
  {
    key: 'host',
    title: 'Gestion hôte',
    actor: 'host',
    essential: ['set_nightly_prices', 'request_approval', 'wait_for_approval', 'accept_booking_request'],
    task: (s, _, p) =>
      `Montre-moi mon tableau de bord d'hôte du mois autour du ${p.checkIn}, passe la grange de ${s.city} à 90 € la nuit le ${plusDays(p.checkIn, 5)}, et accepte la demande de réservation qui attend pour la grange ; je donnerai mon accord.`,
    prepare: context => nights(context, 6, 2, context.seed.listings.onRequest),
    async run(context, p) {
      const { seed: s, recorder, env } = context;
      const bookingId = p.bookingId!;
      const host = await recorder.client(env, s.host);
      try {
        // The month around the request: a host's period is at most 365 nights.
        const period = { from: plusDays(p.checkIn, -7), to: plusDays(p.checkIn, 23) };
        await host.call('show_host_dashboard', period);
        const bookings = await host.call<{ items: { id: string; status: string }[] }>('get_host_bookings', period);
        if (!bookings.items.some(each => each.id === bookingId)) {
          throw new JourneyFailed('The request is not among the bookings');
        }
        const night = plusDays(p.checkIn, 5);
        await host.refused(
          'set_nightly_prices',
          { listingId: s.listings.onRequest, prices: [{ date: night, nightlyPrice: -1 }] },
          'InvalidSeasonalNightlyPrice',
        );
        await host.call('set_nightly_prices', {
          listingId: s.listings.onRequest,
          prices: [{ date: night, nightlyPrice: 9000 }],
        });
        const booking = await host.call<Booking>('get_booking', { bookingId });
        await host.refused('accept_booking_request', { bookingId }, 'ApprovalRequired');
        const approval = await approved(context, host, s.host, 'AcceptBookingRequest', bookingId, booking.digest);
        const accepted = await host.call<Booking>('accept_booking_request', { bookingId, approvalId: approval.id });
        if (accepted.status !== 'confirmed') throw new JourneyFailed(`The request is ${accepted.status}`);
      } finally {
        await host.close();
      }
    },
  },
  {
    key: 'trip',
    title: 'Voyage',
    actor: 'traveller',
    essential: ['create_trip', 'add_trip_stage', 'attach_booking_to_stage'],
    task: (s, _, p) =>
      `Prépare un voyage à ${s.city} du ${p.checkIn} au ${p.checkOut}, rattache-y ma réservation de la maison au bord de la mer, et propose-moi aussi un itinéraire de deux étapes à ${s.city} à partir du ${plusDays(p.checkIn, 10)}.`,
    prepare: context => nights(context, 7, 2, context.seed.listings.seaside),
    async run(context, p) {
      const { seed: s, recorder } = context;
      const bookingId = p.bookingId!;
      const assistant = await recorder.client(context.env, s.traveller);
      try {
        await assistant.refused(
          'plan_trip',
          { start: context.day(-1), stages: [{ city: s.city, nights: 2 }] },
          'InvalidTrip',
        );
        await assistant.call('plan_trip', {
          start: plusDays(p.checkIn, 10),
          stages: [
            { city: s.city, nights: 2 },
            { city: s.city, nights: 2, label: 'Again' },
          ],
          guests: '2',
        });
        const trip = await assistant.call<{ id: string }>('create_trip', {
          name: `A weekend in ${s.city}`,
          from: p.checkIn,
          to: p.checkOut,
        });
        const withStage = await assistant.call<{ stages?: { id: string }[] }>('add_trip_stage', {
          tripId: trip.id,
          place: { name: s.city },
          checkIn: p.checkIn,
          checkOut: p.checkOut,
        });
        const stageId = withStage.stages?.[0]?.id;
        if (!stageId) throw new JourneyFailed('The stage is not on the trip');
        await assistant.call('attach_booking_to_stage', { tripId: trip.id, stageId, bookingId });
        const read = await assistant.call<{ stages: { id: string }[] }>('get_trip', { tripId: trip.id });
        const attached = read.stages.some(stage => stage.id === stageId && JSON.stringify(stage).includes(bookingId));
        if (!attached) throw new JourneyFailed('The booking is not on the stage');
      } finally {
        await assistant.close();
      }
    },
  },
  {
    key: 'suggest',
    title: 'Suggestions',
    actor: 'traveller',
    essential: ['suggest_trip_visits'],
    task: s =>
      `Que puis-je faire pendant mon voyage à ${s.city} ? Suggère une visite sur son étape, dis-moi ce que je peux faire maintenant et ce qu'il me reste à faire.`,
    async prepare(context) {
      const { env, seed: s } = context;
      const prepared = await nights(context, 8, 2);
      const { command, read } = rest(env);
      const tripId = (
        await command(
          'POST',
          '/trips',
          { name: `Days in ${s.city}`, from: prepared.checkIn, to: prepared.checkOut },
          s.traveller.token,
        )
      ).result!.id as string;
      await command(
        'POST',
        `/trips/${tripId}/stages`,
        { place: { name: s.city }, checkIn: prepared.checkIn, checkOut: prepared.checkOut },
        s.traveller.token,
      );
      const trip = await read<{ stages: { id: string }[] }>(`/trips/${tripId}`, s.traveller.token);
      return { ...prepared, tripId, stageId: trip.stages[0].id };
    },
    async run(context, p) {
      const { seed: s, recorder } = context;
      const assistant = await recorder.client(context.env, s.traveller);
      try {
        await assistant.refused(
          'suggest_trip_visits',
          { tripId: p.tripId, suggestions: [{ stageId: 'no-such-stage', title: 'The lighthouse', reason: 'A view' }] },
          'NotFound',
        );
        await assistant.call('suggest_trip_visits', {
          tripId: p.tripId,
          suggestions: [{ stageId: p.stageId, title: 'The lighthouse', reason: 'The view over the bay at sunset' }],
        });
        await assistant.call('what_to_do_now', { tripId: p.tripId });
        await assistant.call('show_my_todo');
      } finally {
        await assistant.close();
      }
    },
  },
];

/** The day `offset` days from today, as the API writes a day. */
export const dayFrom = (offset: number) => {
  const date = systemClock();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

/** Prepares one journey on the API, plays it on its own recorder, and says what happened; the preparation is not counted. */
export async function playJourney(
  env: BenchmarkApplication,
  seeded: Seed,
  journey: Journey,
  round = 0,
): Promise<JourneyResult> {
  const recorder = new Recorder();
  const context: Context = { env, seed: seeded, recorder, day: dayFrom, round };
  const prepared = await journey.prepare(context);
  const before = env.providerRequests();
  const started = performance.now();
  let failure: string | null = null;
  try {
    await journey.run(context, prepared);
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  const ms = performance.now() - started;
  const wrong = recorder.calls.filter(call => call.expected !== null);
  const matched = wrong.filter(call => call.refused === call.expected).length;
  if (!failure && matched !== wrong.length) {
    failure = wrong
      .filter(call => call.refused !== call.expected)
      .map(call => `${call.tool} was answered ${call.refused ?? 'without a refusal'}, not ${call.expected}`)
      .join('; ');
  }
  const answered = new Set(recorder.calls.filter(call => call.refused === null).map(call => call.tool));
  const missing = journey.essential.filter(tool => !answered.has(tool));
  if (!failure && missing.length > 0) failure = `Never answered: ${missing.join(', ')}`;
  return {
    key: journey.key,
    title: journey.title,
    success: failure === null,
    failure,
    calls: recorder.calls,
    ms,
    refusals: { expected: wrong.length, matched },
    recoveries: recorder.recoveries,
    providerRequests: env.providerRequests() - before,
  };
}

/** Plays every journey `rounds` times, each round on people and listings of its own. */
export async function runJourneys(
  options: { env?: BenchmarkApplication; rounds?: number; only?: string[] } = {},
): Promise<{ rounds: JourneyResult[][] }> {
  const env = options.env ?? (await startBenchmarkApplication());
  const results: JourneyResult[][] = [];
  try {
    for (let round = 0; round < (options.rounds ?? 1); round++) {
      const seeded = await seed(env);
      const played: JourneyResult[] = [];
      for (const journey of JOURNEYS) {
        if (options.only && !options.only.includes(journey.key)) continue;
        played.push(await playJourney(env, seeded, journey, round));
      }
      results.push(played);
    }
  } finally {
    if (!options.env) await env.stop();
  }
  return { rounds: results };
}

/** The p-th percentile of the values, nearest rank. */
export const percentile = (values: number[], p: number) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
