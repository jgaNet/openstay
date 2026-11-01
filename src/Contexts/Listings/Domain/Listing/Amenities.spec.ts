import { Amenities, inListOrder } from '@Contexts/Listings/Domain/Listing/Amenities';

describe('Amenities', () => {
  it('has none until its host declares them', () => {
    expect(Amenities.defaults().details).toEqual({ amenities: [] });
  });

  it('keeps the set in the order the host gave it, and accepts an empty set', () => {
    expect(Amenities.create({ amenities: ['pool', 'wifi'] }).data?.details).toEqual({ amenities: ['pool', 'wifi'] });
    expect(Amenities.create({ amenities: [] }).isSuccess()).toBe(true);
  });

  it.each([
    [{ amenities: ['jacuzzi'] }, 'InvalidAmenity'],
    [{ amenities: ['wifi', 'Wifi'] }, 'InvalidAmenity'],
    [{ amenities: ['wifi', 'wifi'] }, 'RepeatedAmenity'],
  ])('refuses %j', (raw, type) => {
    const amenities = Amenities.create(raw);
    expect(amenities.isFailure()).toBe(true);
    expect(amenities.error?.type).toBe(type);
  });

  it('reads the amenities in the order of the list the product gives', () => {
    expect(inListOrder(['pool', 'wifi', 'air-conditioning'])).toEqual(['wifi', 'air-conditioning', 'pool']);
  });
});
