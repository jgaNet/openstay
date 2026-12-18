import { Search } from './Search';

describe('Search', () => {
  it('names a city, one guest and no stay when only a city is given', () => {
    const search = Search.create({ city: '  Lisbon ' });
    expect(search.isFailure()).toBe(false);
    if (search.isFailure()) return;
    expect(search.data.value).toEqual({
      city: 'Lisbon',
      area: null,
      region: null,
      stay: null,
      guests: 1,
      filters: {
        currency: null,
        maxPrice: null,
        amenities: [],
        settings: [],
        pets: false,
        free: false,
        venues: false,
        eventType: null,
        instant: false,
        cancellation: null,
        verified: false,
        minRating: null,
        deals: false,
        writtenIn: null,
      },
      sort: 'default',
      examples: 'none',
      travel: null,
    });
  });

  it('reads the filters as given: a highest price in cents, the amenities named, pets when asked', () => {
    const search = Search.create({
      city: 'Lisbon',
      maxPrice: '12000',
      amenities: 'wifi, pool,wifi',
      pets: 'true',
    });
    if (search.isFailure()) throw new Error('expected a search');
    expect(search.data.value.filters).toEqual({
      currency: null,
      maxPrice: 12000,
      amenities: ['wifi', 'pool'],
      settings: [],
      pets: true,
      free: false,
      venues: false,
      eventType: null,
      instant: false,
      cancellation: null,
      verified: false,
      minRating: null,
      deals: false,
      writtenIn: null,
    });
  });

  it('finds only the listings hosted for free when asked (the free-hosting storm)', () => {
    expect(Search.create({ city: 'Lisbon', free: 'true' }).data?.value.filters.free).toBe(true);
    expect(Search.create({ city: 'Lisbon', free: 'false' }).data?.value.filters.free).toBe(false);
    expect(Search.create({ city: 'Lisbon' }).data?.value.filters.free).toBe(false);
  });

  it('reads the settings named, each once, in the order given (ADR 122)', () => {
    const search = Search.create({ city: 'Lisbon', settings: 'countryside, sea-view,countryside' });
    if (search.isFailure()) throw new Error('expected a search');
    expect(search.data.value.filters.settings).toEqual(['countryside', 'sea-view']);
  });

  it('reads a highest price of 0 as a filter, and pets=false as none', () => {
    const search = Search.create({ city: 'Lisbon', maxPrice: '0', pets: 'false' });
    if (search.isFailure()) throw new Error('expected a search');
    expect(search.data.value.filters).toEqual({
      currency: null,
      maxPrice: 0,
      amenities: [],
      settings: [],
      pets: false,
      free: false,
      venues: false,
      eventType: null,
      instant: false,
      cancellation: null,
      verified: false,
      minRating: null,
      deals: false,
      writtenIn: null,
    });
  });

  it.each([
    ['a highest price below 0', { city: 'Lisbon', maxPrice: '-1' }, 'InvalidMaxPrice'],
    ['a highest price that is a fraction of a cent', { city: 'Lisbon', maxPrice: '99.5' }, 'InvalidMaxPrice'],
    ['a highest price that is not a number', { city: 'Lisbon', maxPrice: 'cheap' }, 'InvalidMaxPrice'],
    ['an empty highest price', { city: 'Lisbon', maxPrice: '' }, 'InvalidMaxPrice'],
    ['an amenity outside the list', { city: 'Lisbon', amenities: 'wifi,jacuzzi' }, 'UnknownFilterAmenity'],
    ['an empty amenity between commas', { city: 'Lisbon', amenities: 'wifi,,pool' }, 'UnknownFilterAmenity'],
    ['a setting outside the list', { city: 'Lisbon', settings: 'seaside,moon' }, 'UnknownFilterSetting'],
    ['an empty setting between commas', { city: 'Lisbon', settings: 'seaside,,city' }, 'UnknownFilterSetting'],
    ['pets that are neither true nor false', { city: 'Lisbon', pets: 'yes' }, 'InvalidPets'],
    ['a free filter that is neither true nor false', { city: 'Lisbon', free: 'yes' }, 'InvalidFreeFilter'],
  ])('refuses %s', (_, raw, type) => {
    const search = Search.create(raw);
    expect(search.isFailure()).toBe(true);
    if (search.isFailure()) expect(search.error.type).toBe(type);
  });

  it('counts the nights from the check-in to the night before the check-out', () => {
    const search = Search.create({ city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 });
    if (search.isFailure()) throw new Error('expected a search');
    expect(search.data.value.stay).toEqual({
      checkIn: new Date('2027-03-01T00:00:00Z'),
      checkOut: new Date('2027-03-04T00:00:00Z'),
      nights: 3,
    });
    expect(search.data.value.guests).toBe(2);
  });

  it.each([
    ['no city', { city: '   ' }, 'SearchNeedsCity'],
    ['a check-in without a check-out', { city: 'Lisbon', checkIn: '2027-03-01' }, 'DatesNotPaired'],
    ['a check-out without a check-in', { city: 'Lisbon', checkOut: '2027-03-02' }, 'DatesNotPaired'],
    ['a check-out on the check-in', { city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-01' }, 'NoNight'],
    ['a check-out before the check-in', { city: 'Lisbon', checkIn: '2027-03-05', checkOut: '2027-03-01' }, 'NoNight'],
    [
      'a day the calendar does not have',
      { city: 'Lisbon', checkIn: '2027-02-30', checkOut: '2027-03-01' },
      'InvalidDate',
    ],
    ['a day not written YYYY-MM-DD', { city: 'Lisbon', checkIn: '01/03/2027', checkOut: '2027-03-02' }, 'InvalidDate'],
    ['zero guests', { city: 'Lisbon', guests: 0 }, 'InvalidGuests'],
    ['a fraction of a guest', { city: 'Lisbon', guests: 1.5 }, 'InvalidGuests'],
    ['guests that are not a number', { city: 'Lisbon', guests: Number.NaN }, 'InvalidGuests'],
  ])('refuses %s', (_, raw, type) => {
    const search = Search.create(raw);
    expect(search.isFailure()).toBe(true);
    if (search.isFailure()) expect(search.error.type).toBe(type);
  });

  it('reads the order as default when none is given or default is named, and as rating when asked', () => {
    for (const [sort, expected] of [
      [undefined, 'default'],
      ['default', 'default'],
      ['rating', 'rating'],
    ] as const) {
      const search = Search.create({ city: 'Lisbon', sort });
      expect(search.isFailure()).toBe(false);
      if (search.isFailure()) return;
      expect(search.data.value.sort).toBe(expected);
    }
  });

  it('refuses an order other than default, rating, price or distance as UnknownSort', () => {
    for (const sort of ['cheapest', 'Rating', '']) {
      const search = Search.create({ city: 'Lisbon', sort });
      expect(search.isFailure()).toBe(true);
      if (search.isFailure()) expect(search.error.type).toBe('UnknownSort');
    }
  });

  it('leaves the example listings out unless asked for them only, and refuses any other value as UnknownExampleFilter', () => {
    expect(Search.create({ city: 'Lisbon' }).data?.value.examples).toBe('none');
    expect(Search.create({ city: 'Lisbon', example: 'only' }).data?.value.examples).toBe('only');
    for (const example of ['yes', 'Only', '', 'true']) {
      const search = Search.create({ city: 'Lisbon', example });
      expect(search.isFailure() && search.error.type).toBe('UnknownExampleFilter');
    }
  });

  it("names a region of France by its ISO 3166-2 code, whatever its case: its country and its départements' prefixes", () => {
    const search = Search.create({ region: 'fr-bre' });
    expect(search.data?.value.region).toEqual({ code: 'FR-BRE', country: 'FR', prefixes: ['22', '29', '35', '56'] });
    expect(search.data?.value.city).toBeNull();
    expect(Search.create({ region: 'FR-20R' }).data?.value.region?.prefixes).toEqual(['20']);
    expect(Search.create({ region: 'FR-971' }).data?.value.region?.prefixes).toEqual(['971']);
    expect(Search.create({ city: 'Brest', region: 'FR-BRE' }).data?.value.city).toBe('Brest');
  });

  it("names a département of France by its own code: its number is its postal codes' prefix, Corsica's two by their first three digits", () => {
    expect(Search.create({ region: 'FR-29' }).data?.value.region).toEqual({
      code: 'FR-29',
      country: 'FR',
      prefixes: ['29'],
    });
    expect(Search.create({ region: 'fr-01' }).data?.value.region?.prefixes).toEqual(['01']);
    expect(Search.create({ region: 'FR-75C' }).data?.value.region?.prefixes).toEqual(['75']);
    expect(Search.create({ region: 'FR-75' }).data?.value.region?.prefixes).toEqual(['75']);
    expect(Search.create({ region: 'FR-2A' }).data?.value.region?.prefixes).toEqual(['200', '201']);
    expect(Search.create({ region: 'FR-2B' }).data?.value.region?.prefixes).toEqual(['202', '206']);
    expect(Search.create({ region: 'FR-20' }).error?.type).toBe('UnknownRegion');
    expect(Search.create({ region: 'FR-96' }).error?.type).toBe('UnknownRegion');
  });

  it('refuses a region that is not on the list as UnknownRegion, and a search with no city, area or region', () => {
    expect(Search.create({ region: 'Bretagne' }).error?.type).toBe('UnknownRegion');
    expect(Search.create({ region: 'ES-CT' }).error?.type).toBe('UnknownRegion');
    expect(Search.create({ region: 3 }).error?.type).toBe('UnknownRegion');
    expect(Search.create({}).error?.type).toBe('SearchNeedsCityOrArea');
  });
});

describe('Search, within a journey (ADR 175)', () => {
  it('searches, without an area, the box the journey cannot leave: as far as its mode goes in its minutes', () => {
    const search = Search.create({ travelFrom: '45.76,4.84', travelMinutes: '30', travelMode: 'cycling' });
    const { area, travel } = search.data!.value;
    expect(travel).toEqual({ from: { latitude: 45.76, longitude: 4.84 }, minutes: 30, mode: 'cycling' });
    // 25 km/h for half an hour: 12.5 km each way, about 0.11 degrees of latitude.
    expect(area!.north - area!.south).toBeCloseTo((2 * 12.5) / 111.195, 5);
    expect(area!.east - area!.west).toBeGreaterThan(area!.north - area!.south);
  });

  it('keeps the area given, and refuses a journey given in part', () => {
    const area = { south: '45', west: '4', north: '46', east: '5' };
    const search = Search.create({ ...area, travelFrom: '45.5,4.5', travelMinutes: '20' });
    expect(search.data!.value.area).toEqual({ south: 45, west: 4, north: 46, east: 5 });
    expect(search.data!.value.travel?.mode).toBe('driving');
    expect(Search.create({ city: 'Lyon', travelMinutes: '20' }).error?.type).toBe('TravelPartial');
  });
});
