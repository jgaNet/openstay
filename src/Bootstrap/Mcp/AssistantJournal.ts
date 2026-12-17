import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { Clock } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { TRANSPORT_SCHEMA } from '@Bootstrap/Fastify/PostgresRateLimits';

/**
 * The assistant's journal (ADR 172): how assistants use the MCP server, counted per day, client, tool, outcome and refusal, to see
 * where they fail — a widget left for its data twin, an operation tried without its approval, an input of the wrong shape, a tool
 * that does not exist, a rule that keeps refusing. It is anonymous by construction: a count, never who called, with what, or what
 * was answered. An administrator reads it, summed over the last days.
 */

/** One call, as the journal counts it. `client` is the assistant's client id, `direct` for a session that is no agent's. */
export interface JournalEntry {
  client: string;
  tool: string;
  outcome: string;
  error?: string;
}

/** What the journal says of a period. */
export interface JournalSummary {
  from: string;
  to: string;
  calls: number;
  /** Every tool called, the most called first: its calls, those answered, and the refusals by the rule that refused. */
  tools: { tool: string; calls: number; ok: number; refused: number; errors: Record<string, number> }[];
  /** The calls an assistant got wrong, by kind (an input of the wrong shape, an approval not asked, a tool that does not exist…). */
  failures: { outcome: string; tool: string; count: number }[];
  /** For each widget, how often it was called, and how often its data twin was, answered: a twin called much more is a widget left. */
  twins: { view: string; data: string; viewCalls: number; dataCalls: number }[];
  /** The calls by client. */
  clients: { client: string; calls: number }[];
}

export interface AssistantJournal {
  note(entry: JournalEntry): Promise<void>;
  /** Whether an account may read the journal: an administrator. */
  mayRead(accountId: string): Promise<boolean>;
  summary(days: number, twins: { view: string; data: string }[]): Promise<JournalSummary>;
}

/** The outcomes that say an assistant called a tool wrongly, rather than a rule refusing what was asked. */
export const ASSISTANT_FAILURES = [
  'invalid-input',
  'approval-required',
  'unknown-tool',
  'insufficient-scope',
  'authentication-required',
];

export const ASSISTANT_CALLS_DDL = `
  CREATE TABLE IF NOT EXISTS assistant_calls (
    day DATE NOT NULL,
    client TEXT NOT NULL,
    tool TEXT NOT NULL,
    outcome TEXT NOT NULL,
    error TEXT NOT NULL DEFAULT '',
    count INTEGER NOT NULL,
    PRIMARY KEY (day, client, tool, outcome, error)
  );
`;

type Row = { client: string; tool: string; outcome: string; error: string; count: number | string };

/**
 * The journal in the transport's schema (ADR 159), counted on the database's own connection (`autonomous()`), so that a call never
 * joins another's transaction: one row per day, client, tool, outcome and refusal, its count added to in one statement.
 */
export class PostgresAssistantJournal implements AssistantJournal {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly clock: Clock,
    private readonly administrators: (accountId: string) => Promise<boolean>,
  ) {
    database.declare(TRANSPORT_SCHEMA, ASSISTANT_CALLS_DDL);
  }

  async note({ client, tool, outcome, error }: JournalEntry): Promise<void> {
    await this.database.autonomous(
      `INSERT INTO assistant_calls AS calls (day, client, tool, outcome, error, count) VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT (day, client, tool, outcome, error) DO UPDATE SET count = calls.count + 1`,
      this.clock().toISOString().slice(0, 10),
      client.slice(0, 200),
      tool.slice(0, 200),
      outcome,
      (error ?? '').slice(0, 200),
    );
  }

  mayRead(accountId: string): Promise<boolean> {
    return this.administrators(accountId);
  }

  async summary(days: number, twins: { view: string; data: string }[]): Promise<JournalSummary> {
    const to = this.clock().toISOString().slice(0, 10);
    const start = new Date(`${to}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - (days - 1));
    const from = start.toISOString().slice(0, 10);
    const rows = await this.database.autonomous<Row>(
      `SELECT client, tool, outcome, error, SUM(count) AS count FROM assistant_calls
       WHERE day >= ? AND day <= ? GROUP BY client, tool, outcome, error`,
      from,
      to,
    );
    return summarise(
      from,
      to,
      rows.map(row => ({ ...row, count: Number(row.count) })),
      twins,
    );
  }
}

/** The summary of counted calls: pure, so that what it says is held by a test without a database. */
export function summarise(
  from: string,
  to: string,
  rows: (JournalEntry & { count: number })[],
  twins: { view: string; data: string }[],
): JournalSummary {
  const tools = new Map<string, JournalSummary['tools'][number]>();
  const clients = new Map<string, number>();
  const failures = new Map<string, JournalSummary['failures'][number]>();
  let calls = 0;
  for (const row of rows) {
    calls += row.count;
    clients.set(row.client, (clients.get(row.client) ?? 0) + row.count);
    const tool = tools.get(row.tool) ?? { tool: row.tool, calls: 0, ok: 0, refused: 0, errors: {} };
    tool.calls += row.count;
    if (row.outcome === 'ok') tool.ok += row.count;
    else {
      tool.refused += row.count;
      const name = row.error || row.outcome;
      tool.errors[name] = (tool.errors[name] ?? 0) + row.count;
    }
    tools.set(row.tool, tool);
    if (ASSISTANT_FAILURES.includes(row.outcome)) {
      const key = `${row.outcome}\u0000${row.tool}`;
      const failure = failures.get(key) ?? { outcome: row.outcome, tool: row.tool, count: 0 };
      failure.count += row.count;
      failures.set(key, failure);
    }
  }
  const answered = (name: string) => tools.get(name)?.ok ?? 0;
  const byCount = <T extends { count?: number; calls?: number }>(a: T, b: T) =>
    (b.count ?? b.calls ?? 0) - (a.count ?? a.calls ?? 0);
  return {
    from,
    to,
    calls,
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool)),
    failures: [...failures.values()].sort(byCount),
    twins: twins
      .map(pair => ({ ...pair, viewCalls: answered(pair.view), dataCalls: answered(pair.data) }))
      .filter(pair => pair.viewCalls + pair.dataCalls > 0),
    clients: [...clients.entries()].map(([client, count]) => ({ client, calls: count })).sort(byCount),
  };
}

export const JOURNAL_TOOL_NAME = 'get_assistant_journal';

/** The journal as a tool for administrators (ADR 172): the transport's own, like the guide (ADR 170). */
export const JOURNAL_TOOL: Tool = {
  name: JOURNAL_TOOL_NAME,
  title: 'get assistant journal',
  description:
    'For an administrator: how assistants used Akoste’s tools over the last `days` days (1 to 90, 30 by default), counted ' +
    'anonymously per tool, outcome and refusal — the calls of each tool, the refusals by the rule that refused, the calls an ' +
    'assistant got wrong (an input of the wrong shape, an operation tried without its approval, a tool that does not exist, a ' +
    'scope missing), each widget beside its data twin, and the calls by client. Anyone else is refused NotAllowed.',
  inputSchema: {
    type: 'object',
    properties: { days: { type: 'integer', minimum: 1, maximum: 90 } },
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    required: ['from', 'to', 'calls', 'tools', 'failures', 'twins', 'clients'],
    properties: {
      from: { type: 'string' },
      to: { type: 'string' },
      calls: { type: 'integer' },
      tools: { type: 'array', items: { type: 'object' } },
      failures: { type: 'array', items: { type: 'object' } },
      twins: { type: 'array', items: { type: 'object' } },
      clients: { type: 'array', items: { type: 'object' } },
    },
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  _meta: {
    securitySchemes: [{ type: 'oauth2', scopes: [] }],
    'openai/toolInvocation/invoking': 'Reading the assistant journal…',
    'openai/toolInvocation/invoked': 'Assistant journal read',
    'akoste/risk': 'L1',
    'akoste/approval': 'none',
  },
};
