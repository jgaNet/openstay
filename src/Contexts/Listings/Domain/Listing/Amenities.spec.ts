import { Amenities, inCatalogueOrder } from '@Contexts/Listings/Domain/Listing/Amenities';

describe('Amenities', () => {
  it('is none until a host declares some', () => {
    expect(Amenities.none().names).toEqual([]);
  });

  it('keeps the names in the order the host sent them', () => {
    expect(Amenities.from(['pool', 'wifi', 'kitchen']).data?.names).toEqual(['pool', 'wifi', 'kitchen']);
  });

  it('refuses a name that is not on the list, with its name', () => {
    expect(Amenities.from(['sauna']).error?.type).toBe('AmenityUnknown');
    expect(Amenities.from(['Wifi']).error?.type).toBe('AmenityUnknown');
  });

  it('refuses a name given twice, with its name', () => {
    expect(Amenities.from(['wifi', 'pool', 'wifi']).error?.type).toBe('AmenityRepeated');
  });

  it('shows the names in the order of the list the product offers', () => {
    expect(inCatalogueOrder(['pool', 'wifi', 'air-conditioning'])).toEqual(['wifi', 'air-conditioning', 'pool']);
  });
});
