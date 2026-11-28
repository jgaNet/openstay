import { Amenities } from './Amenities';

describe('Amenities', () => {
  it('are none until the host declares them', () => {
    expect(Amenities.unset().names).toEqual([]);
  });

  it('take names from the fixed list, in the order given', () => {
    expect(Amenities.create(['pool', 'wifi', 'air-conditioning']).data?.names).toEqual([
      'pool',
      'wifi',
      'air-conditioning',
    ]);
    expect(Amenities.create([]).isSuccess()).toBe(true);
  });

  it('refuse a name outside the list, and a name given twice', () => {
    expect(Amenities.create(['wifi', 'jacuzzi']).isFailure()).toBe(true);
    expect(Amenities.create(['wifi', 'wifi']).isFailure()).toBe(true);
    expect(Amenities.create('wifi').isFailure()).toBe(true);
  });
});
