/**
 * The MCP benchmark with a model choosing the tools (hardening plan, section H): each of the nine reference journeys of
 * src/Bootstrap/Mcp/benchmark/journeys.ts is prepared as the scripted benchmark prepares it, then handed to a Claude model as the
 * person's request, in French, with Akoste's MCP tools and its server instructions, and nothing else. The model calls the tools
 * over the same HTTP endpoint a client would; when it asks the person's approval, the person grants it on Akoste, as a person
 * would, and nothing else is done for it. For each journey it says whether the model reached the end (every tool the journey
 * names as essential called and answered), the tools it chose in order, the calls refused and by which rule, its turns, the
 * tokens it read and wrote, and the time.
 *
 * It asks a model on the Anthropic API, so it costs money at every run: it never runs in CI, and it refuses to start without
 * `--yes`. Credentials: `ant auth login`, or ANTHROPIC_API_KEY (the SDK reads either). The model is Claude Opus 5.6 unless
 * `--model <id>` names another; Opus 5.6 needs the organization's 30-day data retention. Nothing reaches Stripe: the payment
 * provider is the scripted benchmark's fake.
 *
 * Usage: yarn bench:mcp:model --yes [--model claude-opus-5-6] [--only find,book] [out.json]
 * The database server is TEST_DATABASE_URL's (or DATABASE_URL's); the database it makes is dropped at the end.
 */
import { writeFileSync } from 'node:fs';

import Anthropic from '@anthropic-ai/sdk';
import { refusalOf } from '@Bootstrap/Mcp/AkosteMcpServer';
import {
  dayFrom,
  grant,
  JOURNEYS,
  Recorder,
  seed,
  startBenchmarkApplication,
  type Journey,
} from '@Bootstrap/Mcp/benchmark/journeys';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 2)[1];
};
const MODEL = flag('--model') ?? 'claude-opus-5-6';
const ONLY = flag('--only')?.split(',');
const yes = args.includes('--yes');
const [out] = args.filter(each => each !== '--yes');

if (process.env.CI) {
  process.stderr.write('The model benchmark asks a paid API: it does not run in CI.\n');
  process.exit(2);
}
if (!yes) {
  process.stderr.write(
    `This asks ${MODEL} on the Anthropic API for each of the ${ONLY?.length ?? JOURNEYS.length} journeys, which costs money ` +
      '(the tools and instructions are cached between turns; the tokens are counted and printed at the end). Run it again with --yes to go ahead.\n',
  );
  process.exit(2);
}

/** The tool of an operation an approval names: ConfirmBooking is confirm_booking. */
const toolOf = (operation: string) => operation.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();

/** The most turns a model is given for one journey: past it, the journey has not reached its end. */
const MAX_TURNS = 25;

type Chosen = { tool: string; ms: number; refused: string | null };
type Played = {
  key: string;
  title: string;
  reached: boolean;
  missing: string[];
  stop: string;
  turns: number;
  tools: Chosen[];
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  ms: number;
  answer: string;
};

const anthropic = new Anthropic();
const env = await startBenchmarkApplication();
const played: Played[] = [];

try {
  const seeded = await seed(env);
  for (const journey of JOURNEYS) {
    if (ONLY && !ONLY.includes(journey.key)) continue;
    played.push(await play(journey));
    const last = played[played.length - 1];
    process.stderr.write(
      `${journey.title}: ${last.reached ? 'reached' : `not reached (${last.missing.join(', ')})`}\n`,
    );
  }

  async function play(journey: Journey): Promise<Played> {
    const recorder = new Recorder();
    const context = { env, seed: seeded, recorder, day: dayFrom, round: 0 };
    const prepared = await journey.prepare(context);
    const who = journey.actor === 'host' ? seeded.host : seeded.traveller;
    const assistant = await recorder.client(env, who);
    const mcp = assistant.client;
    const { tools: listed } = await mcp.listTools();
    const tools: Anthropic.Beta.BetaTool[] = listed.map(tool => ({
      name: tool.name,
      description: tool.description ?? '',
      input_schema: tool.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
    }));
    const system = mcp.getInstructions() ?? '';
    const messages: Anthropic.Beta.BetaMessageParam[] = [
      { role: 'user', content: journey.task(seeded, dayFrom, prepared) },
    ];
    const chosen: Chosen[] = [];
    const approvals: { id: string; operation: string }[] = [];
    const ranOnApproval = new Set<string>();
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const started = performance.now();
    let stop = 'max_turns';
    let answer = '';
    let turns = 0;
    try {
      for (; turns < MAX_TURNS; turns++) {
        const response = await anthropic.beta.messages.create({
          model: MODEL,
          max_tokens: 16000,
          system,
          tools,
          messages,
          output_config: { effort: 'medium' },
          // The tools and the instructions are the same at every turn: cached, they are read again at a tenth of the price.
          cache_control: { type: 'ephemeral' },
          // A request a safety classifier declines is run again on the model the API routes it to, in the same call.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        });
        tokens.input += response.usage.input_tokens;
        tokens.output += response.usage.output_tokens;
        tokens.cacheRead += response.usage.cache_read_input_tokens ?? 0;
        tokens.cacheWrite += response.usage.cache_creation_input_tokens ?? 0;
        answer = response.content
          .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
          .map(block => block.text)
          .join('\n');
        if (response.stop_reason === 'pause_turn') {
          messages.push({ role: 'assistant', content: response.content });
          continue;
        }
        if (response.stop_reason !== 'tool_use') {
          stop = response.stop_reason ?? 'unknown';
          break;
        }
        messages.push({ role: 'assistant', content: response.content });
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const use of response.content.filter(
          (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use',
        )) {
          const at = performance.now();
          const result = (await mcp.callTool({
            name: use.name,
            arguments: use.input as Record<string, unknown>,
          })) as { isError?: boolean; content?: { type: string; text?: string }[]; structuredContent?: unknown };
          const refused = result.isError ? String(refusalOf(result)?.error ?? 'Unnamed') : null;
          chosen.push({ tool: use.name, ms: performance.now() - at, refused });
          // The person grants on Akoste's page what the assistant asked them to approve, as soon as it is asked.
          if (use.name === 'request_approval' && !result.isError) {
            const id = (result.structuredContent as { id?: string } | undefined)?.id;
            const operation = String((use.input as { operation?: unknown }).operation ?? '');
            if (id) {
              approvals.push({ id, operation });
              await grant(env, who, id);
            }
          }
          results.push({
            type: 'tool_result',
            tool_use_id: use.id,
            is_error: Boolean(result.isError),
            content: (result.content ?? [])
              .filter(block => block.type === 'text')
              .map(block => ({ type: 'text' as const, text: block.text ?? '' })),
          });
        }
        messages.push({ role: 'user', content: results });
      }
      // An operation the person approved runs on Akoste when granted (ADR 119): the model need not call its tool itself. Each
      // approval is read once more at the end, outside what the model chose, and one that ran counts as its tool answered.
      for (const approval of approvals) {
        const read = (await mcp.callTool({ name: 'get_approval', arguments: { approvalId: approval.id } })) as {
          structuredContent?: { status?: string };
        };
        if (read.structuredContent?.status === 'executed') ranOnApproval.add(toolOf(approval.operation));
      }
    } finally {
      await assistant.close();
    }
    const answered = new Set([...chosen.filter(call => !call.refused).map(call => call.tool), ...ranOnApproval]);
    const missing = journey.essential.filter(tool => !answered.has(tool));
    return {
      key: journey.key,
      title: journey.title,
      reached: missing.length === 0 && stop === 'end_turn',
      missing,
      stop,
      turns,
      tools: chosen,
      tokens,
      ms: performance.now() - started,
      answer,
    };
  }
} finally {
  await env.stop();
}

const lines = [
  `| Journey | Reached | Tools chosen | Calls | Refused | Turns | Tokens in / out (cache read) | Time |`,
  `|---|---|---|---|---|---|---|---|`,
  ...played.map(
    each =>
      `| ${each.title} | ${each.reached ? 'yes' : `no (${each.stop}${each.missing.length ? `; missing ${each.missing.join(', ')}` : ''})`} | ` +
      `${each.tools.map(call => (call.refused ? `${call.tool}✗${call.refused}` : call.tool)).join(' → ')} | ${each.tools.length} | ` +
      `${each.tools.filter(call => call.refused).length} | ${each.turns} | ${each.tokens.input} / ${each.tokens.output} (${each.tokens.cacheRead}) | ` +
      `${Math.round(each.ms / 1000)} s |`,
  ),
];
process.stdout.write(`Model: ${MODEL}\n\n${lines.join('\n')}\n`);
if (out) writeFileSync(out, JSON.stringify({ model: MODEL, journeys: played }, null, 2));
