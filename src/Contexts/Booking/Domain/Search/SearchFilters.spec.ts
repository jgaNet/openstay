import { SearchFilters } from '@Contexts/Booking/Domain/Search/SearchFilters';

describe('SearchFilters', () => {
  it('narrows nothing when no filter is given, or each is blank', () => {
    const none = SearchFilters.from({});
    expect(none.isSuccess() && none.data.fields).toEqual({ maxNightlyPrice: undefined, amenities: [], pets: false });

    const blank = SearchFilters.from({ maxPrice: ' ', amenities: '', pets: '' });
    expect(blank.isSuccess() && blank.data.fields).toEqual({ maxNightlyPrice: undefined, amenities: [], pets: false });
  });

  it('keeps a highest price in cents, from 0 up', () => {
    const cheap = SearchFilters.from({ maxPrice: '12000' });
    expect(cheap.isSuccess() && cheap.data.fields.maxNightlyPrice).toBe(12000);

    const free = SearchFilters.from({ maxPrice: '0' });
    expect(free.isSuccess() && free.data.fields.maxNightlyPrice).toBe(0);
  });

  it('refuses a highest price that is below 0, not a whole number of cents, or not a number', () => {
    for (const maxPrice of ['-1', '12.5', '12e3', 'cheap', '9007199254740993']) {
      const refused = SearchFilters.from({ maxPrice });
      expect(refused.isFailure()).toBe(true);
      if (refused.isFailure()) expect(refused.error.type).toBe('MaxPriceInvalid');
    }
  });

  it('keeps the amenities asked for, in the order asked, each once', () => {
    const asked = SearchFilters.from({ amenities: 'pool, wifi,pool' });
    expect(asked.isSuccess() && asked.data.fields.amenities).toEqual(['pool', 'wifi']);
  });

  it('refuses an amenity outside the list the application offers, or an empty one among them', () => {
    for (const amenities of ['sauna', 'wifi,sauna', 'wifi,', 'Wifi']) {
      const refused = SearchFilters.from({ amenities });
      expect(refused.isFailure()).toBe(true);
      if (refused.isFailure()) expect(refused.error.type).toBe('AmenityFilterUnknown');
    }
  });

  it('asks for pets only when it is true, and refuses any other word', () => {
    const withPets = SearchFilters.from({ pets: 'true' });
    expect(withPets.isSuccess() && withPets.data.fields.pets).toBe(true);

    const without = SearchFilters.from({ pets: 'false' });
    expect(without.isSuccess() && without.data.fields.pets).toBe(false);

    const refused = SearchFilters.from({ pets: 'yes' });
    expect(refused.isFailure()).toBe(true);
    if (refused.isFailure()) expect(refused.error.type).toBe('PetsFilterInvalid');
  });
});
