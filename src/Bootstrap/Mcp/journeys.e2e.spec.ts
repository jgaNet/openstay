import {
  JOURNEYS,
  playJourney,
  seed,
  startBenchmarkApplication,
  type BenchmarkApplication,
  type JourneyResult,
  type Seed,
} from './benchmark/journeys';

/**
 * The nine reference journeys of the MCP benchmark (hardening plan, section H), each played once through the MCP server over HTTP:
 * every one reaches its end, every wrong call it makes on purpose is refused by the rule that should refuse it, and every lost
 * answer asked again answers the same thing and runs nothing twice. `yarn bench:mcp` plays them again and again to time them.
 */
let env: BenchmarkApplication;
let seeded: Seed;
const played = new Map<string, JourneyResult>();

beforeAll(async () => {
  env = await startBenchmarkApplication();
  seeded = await seed(env);
}, 60_000);
afterAll(() => env.stop());

describe.each(JOURNEYS.map(journey => [journey.title, journey] as const))('%s', (_, journey) => {
  it('reaches its end, refuses each wrong call by the rule expected, and answers a lost answer the same', async () => {
    const result = await playJourney(env, seeded, journey);
    played.set(journey.key, result);
    expect({ journey: journey.key, failure: result.failure }).toEqual({ journey: journey.key, failure: null });
    expect(result.refusals.expected).toBeGreaterThan(0);
    expect(result.refusals.matched).toBe(result.refusals.expected);
    expect(result.recoveries.same).toBe(result.recoveries.tried);
  }, 60_000);
});

describe('the journeys together', () => {
  it('ask the payment provider once for a payment, however often its answer is asked again, and never for a journey that pays nothing', () => {
    expect(played.get('pay')?.providerRequests).toBe(1);
    expect(played.get('pay')?.recoveries.tried).toBeGreaterThanOrEqual(2);
    // Nothing but the payment journeys reaches the provider.
    for (const key of ['find', 'compare', 'quote', 'book', 'trip', 'suggest'])
      expect(played.get(key)?.providerRequests).toBe(0);
  });

  it('each name the tools that prove their outcome, and each answered every one of them', () => {
    for (const journey of JOURNEYS) {
      expect(journey.essential.length).toBeGreaterThan(0);
      const answered = played
        .get(journey.key)!
        .calls.filter(call => call.refused === null)
        .map(call => call.tool);
      expect(journey.essential.filter(tool => !answered.includes(tool))).toEqual([]);
    }
  });

  it('recover a lost answer in every journey that waits on the person’s approval', () => {
    for (const key of ['book', 'pay', 'cancel', 'host']) expect(played.get(key)?.recoveries.tried).toBeGreaterThan(0);
  });
});
