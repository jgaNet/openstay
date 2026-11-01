import { Location } from '@Contexts/Listings/Domain/Listing/Location';

describe('Location', () => {
  it('takes a latitude and a longitude in range, the edges included', () => {
    expect(Location.create({ latitude: 38.72, longitude: -9.14 }).data?.details).toEqual({
      latitude: 38.72,
      longitude: -9.14,
    });
    expect(Location.create({ latitude: -90, longitude: 180 }).isSuccess()).toBe(true);
    expect(Location.create({ latitude: 90, longitude: -180 }).isSuccess()).toBe(true);
  });

  it.each([
    [{ latitude: 90.5, longitude: 0 }, 'InvalidLatitude'],
    [{ latitude: -91, longitude: 0 }, 'InvalidLatitude'],
    [{ latitude: NaN, longitude: 0 }, 'InvalidLatitude'],
    [{ latitude: 0, longitude: 180.1 }, 'InvalidLongitude'],
    [{ latitude: 0, longitude: -181 }, 'InvalidLongitude'],
    [{ latitude: 0, longitude: Infinity }, 'InvalidLongitude'],
  ])('refuses %j', (raw, type) => {
    const location = Location.create(raw);
    expect(location.isFailure()).toBe(true);
    expect(location.error?.type).toBe(type);
  });
});
