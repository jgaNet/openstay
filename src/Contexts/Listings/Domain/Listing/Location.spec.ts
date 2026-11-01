import { Location } from '@Contexts/Listings/Domain/Listing/Location';

const reason = (result: ReturnType<typeof Location.from>) => {
  if (result.isSuccess()) throw new Error('Expected a refusal');
  return result.error.type;
};

describe('Location', () => {
  it('places a listing at a latitude and a longitude in degrees', () => {
    const result = Location.from({ latitude: 38.7223, longitude: -9.1393 });
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data.latitude).toBe(38.7223);
    expect(result.data.longitude).toBe(-9.1393);
  });

  it('takes the edges of both ranges', () => {
    expect(Location.from({ latitude: -90, longitude: -180 }).isSuccess()).toBe(true);
    expect(Location.from({ latitude: 90, longitude: 180 }).isSuccess()).toBe(true);
  });

  it('refuses a latitude or a longitude out of its range', () => {
    expect(reason(Location.from({ latitude: 90.001, longitude: 0 }))).toBe('CoordinateOutOfRange');
    expect(reason(Location.from({ latitude: -91, longitude: 0 }))).toBe('CoordinateOutOfRange');
    expect(reason(Location.from({ latitude: 0, longitude: 180.5 }))).toBe('CoordinateOutOfRange');
    expect(reason(Location.from({ latitude: 0, longitude: -181 }))).toBe('CoordinateOutOfRange');
  });

  it('refuses a coordinate that is not a number', () => {
    expect(reason(Location.from({ latitude: NaN, longitude: 0 }))).toBe('CoordinateNotANumber');
    expect(reason(Location.from({ latitude: 0, longitude: Infinity }))).toBe('CoordinateNotANumber');
  });
});
