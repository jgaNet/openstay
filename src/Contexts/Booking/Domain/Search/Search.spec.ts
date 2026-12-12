import { Search } from './Search';

describe('Search', () => {
  it('names a city, one guest and no stay when only a city is given', () => {
    const search = Search.create({ city: '  Lisbon ' });
    expect(search.isFailure()).toBe(false);
    if (search.isFailure()) return;
    expect(search.data.value).toEqual({
      city: 'Lisbon',
      area: null,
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
      },
      sort: 'default',
      examples: 'none',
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

  it('refuses an order other than default or rating as UnknownSort', () => {
    for (const sort of ['price', 'Rating', '']) {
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
});
