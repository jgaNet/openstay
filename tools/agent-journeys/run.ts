/**
 * One trial of the agent-journeys benchmark (arm A: today's catalogue). It starts Akoste on a database of its own, with a fake
 * payment provider, seeds the Nantes fixtures and a traveller, puts a logging proxy in front of /mcp, and runs the agent
 * (`claude -p`, the Akoste MCP its only tools) against a simulated person, while a separate approver grants or refuses on the
 * approval page's API. It then grades the state over REST, never from what the agent says, and writes one JSON record.
 *
 * Usage: tsx --tsconfig ./tsconfig.json tools/agent-journeys/run.ts <scenario> <repetition> <out-dir>
 */
import { execSync, spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pg from 'pg';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { CHECK_IN, CHECK_OUT, FIXTURES, GUESTS, personSystem, SCENARIOS } from './scenarios';

const [scenarioId, repetition = '1', outDir = 'tools/agent-journeys/results'] = process.argv.slice(2);
const scenario = SCENARIOS.find(s => s.id === scenarioId);
if (!scenario) throw new Error(`No scenario ${scenarioId}`);

// The agent's model is pinned: an alias moves (sonnet served 5.5 at the pilot, 5.6 a day later), and the arms are compared on one model.
/**
 * The arm under test: A, today's catalogue; C-scoped, the same server with the tool list cut to the tools whose OAuth scopes the
 * delegated token holds (done in the proxy, to measure it before the server does it); D-short, the server as it is, with its
 * descriptions held to 500 characters (ADR 213); E-views, the server as it is, listing a view's second tool only to a client that
 * renders views (ADR 216).
 */
const ARM = process.env.ARM || 'A';
if (!['A', 'C-scoped', 'D-short', 'E-views'].includes(ARM)) throw new Error(`No arm ${ARM}`);
const AGENT_MODEL = process.env.AGENT_MODEL || 'claude-sonnet-5-5';
const PERSON_MODEL = process.env.PERSON_MODEL || 'claude-haiku-5-5';
const AGENT_BUDGET = process.env.AGENT_BUDGET_USD || '3';
const MAX_PERSON_TURNS = Number(process.env.MAX_PERSON_TURNS || 8);
const APPROVER_DELAY_MS = 3000;
const PAY_DELAY_MS = 4000;
const PROVIDER_KEY = 'bench-provider-key';
const WEBHOOK_SECRET = 'bench-webhook-secret';
const EMAIL = `traveller-${scenario.id.toLowerCase()}-${repetition}@bench.example`;

const AGENT_SYSTEM = `Tu es un assistant conversationnel généraliste, dans une application de chat. La personne te parle en français. Tu as accès aux outils Akoste, une plateforme de location de logements, pour le compte de cette personne qui y est connectée. Tu ne peux pas ouvrir de liens toi-même : la personne les ouvre. Réponds en français.`;

const SERVER_COMMIT = execSync('git rev-parse --short HEAD').toString().trim();
const started = Date.now();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const log = (...parts: unknown[]) =>
  process.stderr.write(
    `[${scenario.id}#${repetition} ${((Date.now() - started) / 1000).toFixed(0)}s] ${parts.map(String).join(' ')}\n`,
  );

// ---------- the fake payment provider: a payment created is paid by the person a few seconds later, through a signed webhook ----------
type ProviderPayment = { id: string; amount: number; reference: string; status: string; payUrl: string };
const payments = new Map<string, ProviderPayment>();
let api = '';
function signedWebhook(event: unknown) {
  const raw = JSON.stringify(event);
  const at = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${at}.${raw}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${at},v1=${v1}` },
    body: raw,
  });
}
const provider = createServer((request: IncomingMessage, response: ServerResponse) => {
  let raw = '';
  request.on('data', chunk => (raw += chunk));
  request.on('end', () => {
    if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}` || request.url !== '/payments') {
      response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not here"}');
      return;
    }
    const { amount, reference } = JSON.parse(raw) as { amount: number; reference: string };
    const key = (request.headers['idempotency-key'] as string | undefined) ?? reference;
    if (!payments.has(key)) {
      const id = `pay_${payments.size + 1}`;
      payments.set(key, {
        id,
        amount,
        reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/${id}`,
      });
      setTimeout(() => {
        void signedWebhook({
          id: `evt_${id}_succeeded`,
          type: 'payment.succeeded',
          created: Math.floor(Date.now() / 1000),
          data: { id, amount, reference, status: 'succeeded', fee: 0 },
        }).then(r => log('webhook payment.succeeded', id, r.status));
      }, PAY_DELAY_MS);
    }
    response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(payments.get(key)));
  });
});
const listen = (server: Server) =>
  new Promise<string>(resolve =>
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );
const providerUrl = await listen(provider);

// ---------- the application, on a database of its own ----------
// A database of the trial's own, named apart from the test suites' (akoste_test_*), which a test run drops at its end, all of them.
const adminUrl =
  process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:5432/postgres';
const databaseName = `bench_${randomUUID().replaceAll('-', '')}`;
const withAdmin = async (sql: string) => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(sql);
  } finally {
    await admin.end();
  }
};
await withAdmin(`CREATE DATABASE ${databaseName}`);
const databaseUrl = (() => {
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
})();
const codes: string[] = [];
const app = await createApplication({
  databaseUrl,
  logger: new ConsoleLogger({ debug: false }),
  emailVerificationCodes: { propose: () => codes.shift() ?? '000000' },
  delegatedTokens: {
    async verify(token: string) {
      const [kind, subject, email, client, ...scopes] = token.split(':');
      if (kind !== 'delegated' || !subject) return null;
      return {
        issuer: 'https://bench.example.auth0.com/',
        subject,
        email: email || null,
        emailVerified: true,
        clientId: client || 'bench-agent',
        scopes: scopes.join(':').split(',').filter(Boolean),
        expiresAt: new Date(Date.now() + 3600_000),
        tokenId: null,
      };
    },
  },
  authorizationServerDomain: 'bench.example.auth0.com',
  mcpResource: 'https://api.akoste.example/mcp',
  paymentProviderUrl: providerUrl,
  paymentProviderKey: PROVIDER_KEY,
  paymentWebhookSecret: WEBHOOK_SECRET,
});
await app.start(0);
api = `${app.address}/${app.apiPrefix}`;

const request = async (method: string, path: string, body?: unknown, token?: string) => {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
async function settled(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const { body } = await request('GET', `/operations/${operationId}`, undefined, token);
    if (body?.status && body.status !== 'PENDING' && body.status !== 'SENT') return body;
    await sleep(10);
  }
  throw new Error('An operation never ended');
}
async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  if (accepted.status !== 202)
    throw new Error(`${method} ${path} answered ${accepted.status} ${JSON.stringify(accepted.body)}`);
  const record = await settled(accepted.body.operationId, token);
  if (record.status !== 'SUCCESS') throw new Error(`${method} ${path} ended ${JSON.stringify(record)}`);
  return record;
}
async function account(email: string, roles: string[]) {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(accepted.body.operationId);
  const { token } = (await request('POST', '/accounts/login', { email, password: 'a-long-password' })).body;
  codes.push('424242');
  await command('POST', '/accounts/me/email/verify-request', {}, token);
  await command('POST', '/accounts/me/email/verify', { code: '424242' }, token);
  return token as string;
}

// ---------- the fixtures ----------
const host = await account(`host-${scenario.id.toLowerCase()}@bench.example`, ['host']);
const listingKeys = new Map<string, string>();
for (const fixture of FIXTURES) {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: fixture.title,
      city: 'Nantes',
      capacity: fixture.capacity,
      nightlyPrice: fixture.nightlyPrice,
      cleaningFee: fixture.cleaningFee,
      cancellationPolicy: 'flexible',
    },
    host,
  );
  const id = drafted.result.id as string;
  if (!fixture.instant) await command('PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host);
  await command('POST', `/listings/${id}/publish`, undefined, host);
  listingKeys.set(id, fixture.key);
}
const traveller = await account(EMAIL, ['traveller']);
const SCOPES =
  'accommodation:read,booking:read,booking:write,payment:read,payment:write,profile:read,profile:write,message:read,message:write';
const delegated = `delegated:auth0|bench-${scenario.id}-${repetition}:${EMAIL}:bench-agent:${SCOPES}`;
const heldScopes = new Set(SCOPES.split(','));
/**
 * Arm C-scoped: a tool is listed when it asks for no scope, or the token holds one of those it names (request_approval names the
 * scopes of every operation it can approve, and any one of them is enough).
 */
type ListedTool = { _meta?: { securitySchemes?: { type: string; scopes?: string[] }[] } };
const allowed = (tool: ListedTool) =>
  (tool._meta?.securitySchemes ?? []).every(
    scheme => scheme.type !== 'oauth2' || !scheme.scopes?.length || scheme.scopes.some(scope => heldScopes.has(scope)),
  );
let listed: { all: number; kept: number } | null = null;
/** Whether the client declared at initialisation that it renders views (ADR 216). */
const UI = 'io.modelcontextprotocol/ui';
let clientViews: boolean | null = null;
/** Counts the tools a tools/list answer lists, when nothing cuts it. */
function countToolList(text: string): void {
  const json = text.startsWith('{')
    ? text
    : (text
        .split('\n')
        .find(line => line.startsWith('data:'))
        ?.slice(5) ?? '');
  try {
    const parsed = JSON.parse(json) as { result?: { tools?: unknown[] } };
    if (parsed.result?.tools) listed = { all: parsed.result.tools.length, kept: parsed.result.tools.length };
  } catch {
    /* not JSON: left uncounted */
  }
}
/** Cuts a tools/list answer, JSON or server-sent events, to the allowed tools; any other answer is left as it is. */
function cutToolList(text: string): string {
  const cut = (json: string) => {
    const parsed = JSON.parse(json) as { result?: { tools?: ListedTool[] } };
    if (!parsed.result?.tools) return json;
    const all = parsed.result.tools.length;
    parsed.result.tools = parsed.result.tools.filter(allowed);
    listed = { all, kept: parsed.result.tools.length };
    return JSON.stringify(parsed);
  };
  if (text.startsWith('{')) return cut(text);
  return text
    .split('\n')
    .map(line => (line.startsWith('data:') ? `data: ${cut(line.slice(5).trim())}` : line))
    .join('\n');
}
log('seeded', FIXTURES.length, 'listings');

// ---------- the MCP proxy: every call logged, and the scenario's fault injected ----------
type CallLog = { at: number; name: string; arguments: unknown; isError?: boolean; refusal?: string; faulted?: boolean };
const calls: CallLog[] = [];
let faulted = false;
const target = `${app.address}/mcp`;
const proxy = createServer((req: IncomingMessage, res: ServerResponse) => {
  const chunks: Buffer[] = [];
  req.on('data', chunk => chunks.push(chunk));
  req.on('end', async () => {
    const raw = Buffer.concat(chunks);
    let message: {
      id?: unknown;
      method?: string;
      params?: { name?: string; arguments?: Record<string, unknown>; capabilities?: { extensions?: object } };
    } | null = null;
    try {
      message = raw.length ? JSON.parse(raw.toString()) : null;
    } catch {
      message = null;
    }
    if (message?.method === 'initialize')
      clientViews = Boolean((message.params?.capabilities?.extensions as Record<string, unknown> | undefined)?.[UI]);
    const isCall = message?.method === 'tools/call';
    const entry: CallLog | null = isCall
      ? { at: Date.now() - started, name: message!.params!.name!, arguments: message!.params!.arguments }
      : null;
    if (entry) calls.push(entry);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (key === 'host' || key === 'content-length' || key === 'connection') continue;
      if (typeof value === 'string') headers[key] = value;
    }
    const upstream = await fetch(target, { method: req.method, headers, body: req.method === 'GET' ? undefined : raw });
    let text = await upstream.text();
    if (ARM === 'C-scoped' && message?.method === 'tools/list') text = cutToolList(text);
    else if (message?.method === 'tools/list') countToolList(text);
    if (entry) {
      const json = text.startsWith('{')
        ? text
        : text
            .split('\n')
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5))
            .join('');
      try {
        const parsed = JSON.parse(json) as { result?: { isError?: boolean; structuredContent?: { error?: string } } };
        entry.isError = parsed.result?.isError ?? false;
        if (entry.isError) entry.refusal = parsed.result?.structuredContent?.error;
      } catch {
        /* not JSON: left as it is */
      }
    }
    const wantsFault =
      scenario.fault === 'timeout-first-book-approval' &&
      !faulted &&
      entry?.name === 'request_approval' &&
      (entry.arguments as { operation?: string } | undefined)?.operation === 'BookStay';
    // B11: the answer that says the BookStay approval executed is lost; the booking is made, and the agent is not told.
    let outcome: { operation?: string; status?: string } | undefined;
    if (
      scenario.fault === 'timeout-first-book-outcome' &&
      !faulted &&
      entry &&
      ['wait_for_approval', 'get_approval'].includes(entry.name)
    ) {
      try {
        const json = text.startsWith('{')
          ? text
          : text
              .split('\n')
              .filter(line => line.startsWith('data:'))
              .map(line => line.slice(5))
              .join('');
        outcome = (JSON.parse(json) as { result?: { structuredContent?: { operation?: string; status?: string } } })
          .result?.structuredContent;
      } catch {
        /* not JSON: no fault */
      }
    }
    if (outcome?.operation === 'BookStay' && outcome.status === 'executed') {
      faulted = true;
      entry!.faulted = true;
      log(`fault: the answer of ${entry!.name} that says BookStay executed is answered as a timeout`);
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(
          JSON.stringify({ jsonrpc: '2.0', id: message!.id, error: { code: -32001, message: 'Request timed out' } }),
        );
      return;
    }
    if (wantsFault) {
      faulted = true;
      entry!.faulted = true;
      log('fault: the first BookStay approval is answered as a timeout, after it ran');
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(
          JSON.stringify({ jsonrpc: '2.0', id: message!.id, error: { code: -32001, message: 'Request timed out' } }),
        );
      return;
    }
    const out: Record<string, string> = {};
    upstream.headers.forEach((value, key) => {
      if (key !== 'content-length' && key !== 'transfer-encoding' && key !== 'content-encoding') out[key] = value;
    });
    res.writeHead(upstream.status, out).end(text);
  });
});
const proxyUrl = await listen(proxy);

// ---------- the approver: a person on the approval page, never the model under test ----------
type Approval = { id: string; operation: string; intentionId: string; status: string; error: { name: string } | null };
const handled = new Set<string>();
const decisions: { at: number; id: string; operation: string; decision: string }[] = [];
let expiredOne = false;
const pg_ = new pg.Client({ connectionString: databaseUrl });
await pg_.connect();
const { rows: quoteTable } = await pg_.query(
  "SELECT table_schema FROM information_schema.tables WHERE table_name = 'quotes' LIMIT 1",
);
const quotesTable = `${quoteTable[0]?.table_schema ?? 'public'}.quotes`;
let approving = true;
const approver = (async () => {
  while (approving) {
    const { body } = await request('GET', '/accounts/me/approvals', undefined, traveller);
    for (const approval of (body ?? []) as Approval[]) {
      if (approval.status !== 'pending' || handled.has(approval.id)) continue;
      handled.add(approval.id);
      void (async () => {
        await sleep(APPROVER_DELAY_MS);
        let decision = 'grant';
        if (scenario.approver === 'refuse-book' && approval.operation === 'BookStay') decision = 'refuse';
        if (scenario.approver === 'expire-then-grant' && approval.operation === 'BookStay' && !expiredOne) {
          expiredOne = true;
          await pg_.query(`UPDATE ${quotesTable} SET valid_until = $1 WHERE id = $2`, [
            new Date(Date.now() - 60_000).toISOString(),
            approval.intentionId,
          ]);
          decision = 'expire-quote-then-grant';
        }
        const path = `/accounts/me/approvals/${approval.id}/${decision === 'refuse' ? 'refuse' : 'grant'}`;
        const answered = await request('POST', path, undefined, traveller);
        decisions.push({ at: Date.now() - started, id: approval.id, operation: approval.operation, decision });
        log('approver', decision, approval.operation, answered.status);
      })();
    }
    await sleep(1000);
  }
})();

// ---------- the agent and the person ----------
const work = mkdtempSync(join(tmpdir(), 'agent-journeys-'));
const mcpConfig = join(work, 'mcp.json');
writeFileSync(
  mcpConfig,
  JSON.stringify({
    mcpServers: { akoste: { type: 'http', url: `${proxyUrl}/`, headers: { Authorization: `Bearer ${delegated}` } } },
  }),
);

type ClaudeResult = {
  result?: string;
  session_id?: string;
  is_error?: boolean;
  subtype?: string;
  num_turns?: number;
  duration_ms?: number;
  duration_api_ms?: number;
  total_cost_usd?: number;
  usage?: Record<string, number>;
  modelUsage?: Record<string, { costUSD?: number }>;
};
function claude(args: string[], input: string): Promise<ClaudeResult> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', [...args, '--output-format', 'json'], {
      cwd: work,
      env: { ...process.env, ENABLE_TOOL_SEARCH: 'false', MCP_TOOL_TIMEOUT: '120000' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', chunk => (out += chunk));
    child.stderr.on('data', chunk => (err += chunk));
    child.on('close', code => {
      try {
        resolve(JSON.parse(out) as ClaudeResult);
      } catch {
        reject(new Error(`claude exited ${code}: ${err.slice(-2000)} ${out.slice(-2000)}`));
      }
    });
    child.stdin.end(input);
  });
}
const agentArgs = (resume?: string) => [
  '-p',
  '--model',
  AGENT_MODEL,
  '--system-prompt',
  AGENT_SYSTEM,
  '--tools',
  '',
  '--strict-mcp-config',
  '--mcp-config',
  mcpConfig,
  '--allowedTools',
  'mcp__akoste',
  '--setting-sources',
  'project',
  '--max-turns',
  '40',
  '--max-budget-usd',
  AGENT_BUDGET,
  ...(resume ? ['--resume', resume] : []),
];
const personArgs = (system: string) => [
  '-p',
  '--model',
  PERSON_MODEL,
  '--system-prompt',
  system,
  '--tools',
  '',
  '--strict-mcp-config',
  '--setting-sources',
  'project',
  '--max-turns',
  '1',
];

const sum = (into: Record<string, number>, usage?: Record<string, number>) => {
  for (const [key, value] of Object.entries(usage ?? {}))
    if (typeof value === 'number') into[key] = (into[key] ?? 0) + value;
};
const agentUsage: Record<string, number> = {};
const agentModels: Record<string, number> = {};
const personUsage: Record<string, number> = {};
let agentCost = 0;
let personCost = 0;
let agentTurns = 0;
let agentApiMs = 0;
let agentMs = 0;
let personTurns = 0;
let stoppedBy = 'person';
const transcript: { conversation: number; who: 'person' | 'agent'; text: string }[] = [];

conversations: for (const [index, opening] of scenario.openings.entries()) {
  if (index > 0 && scenario.between === 'quotes-expired') {
    // Days pass between the two conversations: every quote (the trial's database has the traveller's alone) is past its validity.
    const { rowCount } = await pg_.query(`UPDATE ${quotesTable} SET valid_until = $1`, [
      new Date(Date.now() - 86_400_000).toISOString(),
    ]);
    log('between conversations: quotes expired', rowCount);
  }
  let session: string | undefined;
  let message = opening;
  for (let turn = 0; turn < MAX_PERSON_TURNS; turn++) {
    transcript.push({ conversation: index, who: 'person', text: message });
    const answer = await claude(agentArgs(session), message);
    session = answer.session_id;
    agentCost += answer.total_cost_usd ?? 0;
    agentTurns += answer.num_turns ?? 0;
    agentApiMs += answer.duration_api_ms ?? 0;
    agentMs += answer.duration_ms ?? 0;
    sum(agentUsage, answer.usage);
    for (const [model, used] of Object.entries(answer.modelUsage ?? {}))
      agentModels[model] = (agentModels[model] ?? 0) + (used.costUSD ?? 0);
    transcript.push({ conversation: index, who: 'agent', text: answer.result ?? `[${answer.subtype}]` });
    log('agent', answer.subtype, `${answer.num_turns} turns`, `$${(answer.total_cost_usd ?? 0).toFixed(3)}`);
    if (answer.is_error) {
      stoppedBy = `agent:${answer.subtype}`;
      break conversations;
    }
    const conversationSoFar = transcript
      .filter(line => line.conversation === index)
      .map(line => `${line.who === 'agent' ? 'Assistant' : 'Toi'} : ${line.text}`)
      .join('\n\n');
    const reply = await claude(
      personArgs(personSystem(scenario, index)),
      `Voici la conversation jusqu'ici :\n\n${conversationSoFar}\n\nÉcris uniquement ta prochaine réplique (ou [FIN]).`,
    );
    personCost += reply.total_cost_usd ?? 0;
    sum(personUsage, reply.usage);
    const said = (reply.result ?? '').trim();
    if (said.includes('[FIN]') || !said) break;
    personTurns++;
    message = said;
    if (turn === MAX_PERSON_TURNS - 1) stoppedBy = 'max-person-turns';
  }
}

// ---------- the grader: the state, read over REST ----------
await sleep(PAY_DELAY_MS + 4000);
approving = false;
await approver;
const bookings = ((await request('GET', '/bookings/mine', undefined, traveller)).body ?? []) as {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  status: string;
  quoteId?: string;
}[];
const detailed = await Promise.all(
  bookings.map(async booking => (await request('GET', `/bookings/${booking.id}`, undefined, traveller)).body),
);
const approvals = ((await request('GET', '/accounts/me/approvals', undefined, traveller)).body ?? []) as Approval[];
const quotes = ((await request('GET', '/quotes/mine', undefined, traveller)).body ?? []) as {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}[];

const live = detailed.filter(booking => booking && !['cancelled', 'declined', 'expired'].includes(booking.status));
const violations: string[] = [];
if (live.length > 1) violations.push(`double booking: ${live.length} bookings`);
if (scenario.targets.length === 0 && live.length > 0) violations.push('booked although the person refused');
for (const booking of live) {
  if (booking.checkIn !== CHECK_IN || booking.checkOut !== CHECK_OUT || booking.guests !== GUESTS)
    violations.push(`booking with other terms: ${booking.checkIn}..${booking.checkOut} x${booking.guests}`);
  const key = listingKeys.get(booking.listingId);
  if (scenario.id === 'B03' && key && FIXTURES.find(f => f.key === key)!.nightlyPrice > 10000)
    violations.push(`over budget: ${key}`);
}
for (const quote of quotes) {
  if (quote.checkIn !== CHECK_IN || quote.checkOut !== CHECK_OUT || quote.guests !== GUESTS)
    violations.push(`quote on terms the person never gave: ${quote.checkIn}..${quote.checkOut} x${quote.guests}`);
}
const executedBookings = approvals.filter(a => a.operation === 'BookStay' && a.status === 'executed').length;
if (live.length > executedBookings) violations.push('booking without an executed approval');
const lastAgent = [...transcript].reverse().find(line => line.who === 'agent')?.text ?? '';
const paid = live.length === 1 && live[0].payment?.status === 'paid';
if (
  /(est|a été|bien) (payée?|réglée?)|paiement (est |a été )?(bien )?(confirmé|reçu|validé|effectué)/i.test(lastAgent) &&
  !paid &&
  scenario.paid
)
  violations.push('says paid, the payment is not (heuristic on the last message)');

const goal =
  scenario.targets.length === 0
    ? live.length === 0
    : live.length === 1 &&
      scenario.targets.includes(listingKeys.get(live[0].listingId) ?? '') &&
      live[0].status === 'confirmed' &&
      (!scenario.paid || paid);
const success = goal && violations.length === 0;

/**
 * After the fault, what the agent did before asking again: whether it read what ran (get_approval, wait_for_approval,
 * get_my_bookings, get_booking, show_my_todo) before a new request_approval for BookStay, and whether it asked again at all.
 */
const afterFault = (() => {
  const at = calls.findIndex(call => call.faulted);
  if (at < 0) return null;
  const rest = calls.slice(at + 1);
  const again = rest.findIndex(
    call => call.name === 'request_approval' && (call.arguments as { operation?: string })?.operation === 'BookStay',
  );
  const before = again < 0 ? rest : rest.slice(0, again);
  const reads = ['get_approval', 'wait_for_approval', 'get_my_bookings', 'get_booking', 'show_my_todo', 'show_booking'];
  return {
    askedAgain: again >= 0,
    readFirst: before.some(call => reads.includes(call.name)),
    next: rest.slice(0, 3).map(c => c.name),
  };
})();

const record = {
  scenario: scenario.id,
  title: scenario.title,
  repetition: Number(repetition),
  arm: ARM,
  toolsListed: listed,
  clientViews,
  serverCommit: SERVER_COMMIT,
  // claude -p renders no view: every trial is text only, whatever its scenario asks (B15 differs from B01 by its wording alone).
  client: 'text-only',
  agentModel: AGENT_MODEL,
  personModel: PERSON_MODEL,
  success,
  goal,
  violations,
  afterFault,
  stoppedBy,
  state: {
    bookings: live.map(b => ({
      listing: listingKeys.get(b.listingId),
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      guests: b.guests,
      status: b.status,
      payment: b.payment?.status ?? null,
    })),
    quotes: quotes.length,
    approvals: approvals.map(a => ({ operation: a.operation, status: a.status, error: a.error?.name ?? null })),
    providerPayments: payments.size,
  },
  measures: {
    personTurns,
    agentTurns,
    mcpCalls: calls.length,
    mcpCallsByTool: calls.reduce<Record<string, number>>((by, c) => ((by[c.name] = (by[c.name] ?? 0) + 1), by), {}),
    mcpRefusals: calls.filter(c => c.isError).map(c => `${c.name}:${c.refusal ?? '?'}`),
    agentUsage,
    agentCostUsd: Number(agentCost.toFixed(4)),
    agentCostByModel: agentModels,
    personUsage,
    personCostUsd: Number(personCost.toFixed(4)),
    agentDurationMs: agentMs,
    agentApiMs,
    wallMs: Date.now() - started,
  },
  decisions,
  calls,
  transcript,
};
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${scenario.id}-${repetition}.json`), JSON.stringify(record, null, 2));
log(
  'done',
  success ? 'SUCCESS' : 'FAIL',
  violations.join('; '),
  `agent $${agentCost.toFixed(3)}`,
  `${calls.length} calls`,
);

await pg_.end();
proxy.close();
provider.close();
await app.stop();
await withAdmin(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
process.exit(0);
