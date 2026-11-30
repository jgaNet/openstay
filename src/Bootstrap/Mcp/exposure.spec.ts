import { loadExposures, parseExposure, validateExposures } from './exposure';
import { operations } from './operations';

/**
 * The check of ADR 101: the fragments under `exposure/` are held to the transport's table, and a fragment that
 * contradicts what the code says is refused before anything is served.
 */
describe('the exposure fragments', () => {
  const exposures = loadExposures(process.cwd());

  it('name operations of the table only, once each, and agree with what the code says', () => {
    expect(validateExposures(exposures, operations)).toEqual([]);
    expect(exposures.length).toBeGreaterThan(0);
  });

  it('are the catalogue of phase 1, the host’s photos and the hotels: public reads, the commands at L2, nothing engaging', () => {
    expect(exposures.map(exposure => exposure.mcp.name).sort()).toEqual([
      'add_listing_photo',
      'add_room_type',
      'add_units',
      'allot_rooms',
      'block_units',
      'calculate_total_price',
      'check_availability',
      'create_booking_quote',
      'get_accommodation_details',
      'get_accommodation_reviews',
      'get_exchange_rates',
      'get_host_rating',
      'get_platform_fees',
      'get_room_type',
      'locate_establishment',
      'open_establishment',
      'remove_listing_photo',
      'reorder_listing_photos',
      'search_accommodations',
      'search_room_types',
      'set_room_type_price',
    ]);
    for (const name of ['add_listing_photo', 'reorder_listing_photos', 'remove_listing_photo']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Listings',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
        execution: { idempotent: false },
      });
    }
    // The hotels (the hotels storm): the traveller's public reads, and the commands of the host and the traveller at L2.
    for (const name of ['search_room_types', 'get_room_type']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Hotels',
        mcp: { read_only: true, risk: 'L0' },
        security: { caller: 'anyone', scopes: [] },
      });
    }
    for (const name of [
      'open_establishment',
      'locate_establishment',
      'add_room_type',
      'add_units',
      'set_room_type_price',
      'block_units',
    ]) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Hotels',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
        execution: { idempotent: false },
      });
    }
    expect(exposures.find(exposure => exposure.mcp.name === 'allot_rooms')).toMatchObject({
      context: 'Hotels',
      mcp: { read_only: false, risk: 'L2' },
      security: { caller: 'signed-in', scopes: ['booking:write'] },
    });
    expect(exposures.filter(exposure => exposure.mcp.risk === 'L3' || exposure.mcp.risk === 'L4')).toEqual([]);
  });

  const fragment = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      operation: 'GetRates',
      context: 'Pricing',
      mcp: { name: 'get_exchange_rates', description: 'The rates', read_only: true, risk: 'L0', approval: 'none' },
      security: { caller: 'anyone', scopes: [] },
      execution: { idempotent: true },
      ...overrides,
    });

  it('refuse a malformed fragment at parse, naming the field', () => {
    expect(() => parseExposure('- a list', 'x.yaml')).toThrow(/YAML mapping/);
    expect(() => parseExposure(fragment({ mcp: { name: 'Bad Name' } }), 'x.yaml')).toThrow(/mcp\.name/);
    expect(() => parseExposure(fragment({ execution: {} }), 'x.yaml')).toThrow(/execution\.idempotent/);
    expect(() =>
      parseExposure(
        fragment({ mcp: { name: 'ok_name', description: 'd', read_only: true, risk: 'L9', approval: 'none' } }),
        'x.yaml',
      ),
    ).toThrow(/mcp\.risk/);
  });

  it('refuse a fragment that contradicts the table', () => {
    const parsed = (overrides: Record<string, unknown>) => parseExposure(fragment(overrides), 'x.yaml');
    expect(validateExposures([parsed({ operation: 'BookStay', context: 'Booking' })], operations)).toEqual([
      expect.stringMatching(/no operation of that name/),
    ]);
    expect(
      validateExposures(
        [
          parsed({
            operation: 'QuoteStay',
            context: 'Booking',
            security: { caller: 'signed-in', scopes: ['booking:write'] },
          }),
        ],
        operations,
      ),
    ).toEqual([
      expect.stringMatching(/read_only is false of a command/),
      expect.stringMatching(/risk is L2 at least/),
      expect.stringMatching(/takes no idempotency key/),
    ]);
    expect(
      validateExposures(
        [
          parsed({
            mcp: { name: 'get_exchange_rates', description: 'd', read_only: true, risk: 'L3', approval: 'none' },
          }),
        ],
        operations,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/runs on an approval/),
        expect.stringMatching(/only a public read/),
      ]),
    );
    expect(validateExposures([parsed({ security: { caller: 'anyone', scopes: ['x'] } })], operations)).toEqual([
      expect.stringMatching(/requires no scope/),
    ]);
    expect(
      validateExposures([parsed({}), parsed({ operation: 'GetListing', context: 'Listings' })], operations),
    ).toEqual([expect.stringMatching(/already used/)]);
  });
});
