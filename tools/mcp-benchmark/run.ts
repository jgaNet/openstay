/**
 * The MCP benchmark (hardening plan, section H): the nine reference journeys of src/Bootstrap/Mcp/benchmark/journeys.ts, played
 * `rounds` times through Akoste's MCP server over HTTP, each round on people and listings of its own, on a database of its own
 * and against a fake payment provider: nothing reaches Stripe, no model is asked. For each journey it says how many rounds reached
 * their end, the tools called in order, the time of the journey and of a call (p50, p95), the wrong calls refused by the rule
 * expected, and the lost answers that answered the same thing when asked again.
 *
 * Usage: yarn bench:mcp [rounds=3] [out.json]
 * The database server is TEST_DATABASE_URL's (or DATABASE_URL's); the database it makes is dropped at the end.
 * A model choosing the tools is another script: tools/mcp-benchmark/model.ts (`--model` here only says so).
 */
import { writeFileSync } from 'node:fs';

import { JOURNEYS, percentile, runJourneys } from '@Bootstrap/Mcp/benchmark/journeys';

const args = process.argv.slice(2);
if (args.includes('--model')) {
  process.stderr.write('A model chooses the tools in tools/mcp-benchmark/model.ts: yarn bench:mcp:model\n');
  process.exit(2);
}
const [roundsArg = '3', out] = args;
const ROUNDS = Number(roundsArg);

const started = Date.now();
const { rounds } = await runJourneys({ rounds: ROUNDS });

const ms = (value: number) => `${Math.round(value)} ms`;
const summary = JOURNEYS.map(journey => {
  const played = rounds.map(round => round.find(result => result.key === journey.key)!).filter(Boolean);
  const calls = played.flatMap(result => result.calls.map(call => call.ms));
  const failures = played.filter(result => !result.success).map(result => result.failure);
  return {
    key: journey.key,
    title: journey.title,
    succeeded: played.filter(result => result.success).length,
    rounds: played.length,
    tools: played[0]?.calls.map(call => (call.expected ? `${call.tool}✗` : call.tool)) ?? [],
    calls: played[0]?.calls.length ?? 0,
    journey: {
      p50: percentile(
        played.map(result => result.ms),
        50,
      ),
      p95: percentile(
        played.map(result => result.ms),
        95,
      ),
    },
    call: { p50: percentile(calls, 50), p95: percentile(calls, 95) },
    refusals: played.reduce(
      (sum, result) => ({
        expected: sum.expected + result.refusals.expected,
        matched: sum.matched + result.refusals.matched,
      }),
      { expected: 0, matched: 0 },
    ),
    recoveries: played.reduce(
      (sum, result) => ({ tried: sum.tried + result.recoveries.tried, same: sum.same + result.recoveries.same }),
      { tried: 0, same: 0 },
    ),
    providerRequests: played.reduce((sum, result) => sum + result.providerRequests, 0),
    failures,
  };
});

const lines = [
  `MCP journeys, ${ROUNDS} round(s), ${new Date(started).toISOString()}, ${Math.round((Date.now() - started) / 1000)} s`,
  '',
  '| Journey | Reached its end | Calls | Journey p50 / p95 | Call p50 / p95 | Refused by the rule expected | Lost answers answered the same | Provider requests |',
  '|---|---|---|---|---|---|---|---|',
  ...summary.map(
    each =>
      `| ${each.title} | ${each.succeeded}/${each.rounds} | ${each.calls} | ${ms(each.journey.p50)} / ${ms(each.journey.p95)} | ${ms(each.call.p50)} / ${ms(each.call.p95)} | ${each.refusals.matched}/${each.refusals.expected} | ${each.recoveries.same}/${each.recoveries.tried} | ${each.providerRequests} |`,
  ),
  '',
  'Tools, in the order called (✗ a wrong call made on purpose):',
  '',
  ...summary.map(each => `- ${each.title}: ${each.tools.join(' → ')}`),
  ...summary.flatMap(each => each.failures.map(failure => `- FAILED ${each.title}: ${failure}`)),
];
process.stdout.write(`${lines.join('\n')}\n`);
if (out)
  writeFileSync(
    out,
    JSON.stringify({ rounds: ROUNDS, at: new Date(started).toISOString(), summary, results: rounds }, null, 2),
  );
process.exit(summary.every(each => each.succeeded === each.rounds) ? 0 : 1);
