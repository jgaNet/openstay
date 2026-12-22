import { loadExposures, validateExposures } from './exposure';
import { JOURNEY_EXPOSURE_DIR, journeyOperations, offeredCatalogue } from './journeyOperations';
import { nextStepsOf } from './nextSteps';
import { operations } from './operations';

/**
 * The journey tools behind the JOURNEYS switch (ADR 195, ADR 196): their fragments, apart under `exposure/journeys`, are held to
 * their table as every fragment is; the switch off adds nothing to the catalogue, on adds them; a journey's next step is said with
 * the tool that takes it.
 */
describe('the journey tools', () => {
  const root = process.cwd();
  const base = { exposures: loadExposures(root), operations };
  const journeys = loadExposures(root, JOURNEY_EXPOSURE_DIR);

  it('agree with their table, and with every other tool beside them', () => {
    expect(validateExposures(journeys, journeyOperations)).toEqual([]);
    const on = offeredCatalogue(root, base, { journeys: true });
    expect(validateExposures(on.exposures, on.operations)).toEqual([]);
    expect(on.exposures.length).toBe(base.exposures.length + journeys.length);
  });

  it('are offered only with the switch on: off, the catalogue is the one without them', () => {
    expect(offeredCatalogue(root, base, { journeys: false })).toBe(base);
    expect(base.exposures.map(exposure => exposure.mcp.name)).not.toContain('get_journey');
  });

  it('read under booking:read and change under booking:write, and describe each in the person’s words', () => {
    for (const exposure of journeys) {
      expect(exposure.security.scopes).toEqual([exposure.mcp.read_only ? 'booking:read' : 'booking:write']);
      expect(exposure.mcp.description).not.toMatch(/ADR \d|\bL[0-4]\b|\w+:(read|write)\b/);
    }
  });

  it('say a journey’s next step with the tool that takes it, and its arguments', () => {
    const journey = {
      id: 'journey-1',
      status: 'open',
      nextSteps: [
        {
          kind: 'call',
          operation: 'QuoteStay',
          arguments: { listingId: 'listing-1' },
          ask: [],
          why: 'No quote is noted.',
        },
      ],
    };
    expect(nextStepsOf('get_journey', journey)).toEqual([
      'Journey journey-1: No quote is noted. Call create_booking_quote with {"listingId":"listing-1"}, then note what it answered on the journey.',
    ]);
    expect(
      nextStepsOf('get_my_journeys', { items: [journey, { ...journey, id: 'j-2', status: 'abandoned' }] }),
    ).toHaveLength(1);
    expect(nextStepsOf('get_my_journeys', { items: [] })[0]).toMatch(/start_booking_journey/);
  });
});
