import { Location } from './Location';

describe('Location', () => {
  it('places a place at a latitude and a longitude in degrees, the edges of both ranges included', () => {
    const low = Location.create({ latitude: -90, longitude: -180 });
    const high = Location.create({ latitude: 90, longitude: 180 });
    if (low.isFailure() || high.isFailure()) throw new Error('expected both places');
    expect(low.data.value).toEqual({ latitude: -90, longitude: -180, postalCode: null });
    expect(high.data.value).toEqual({ latitude: 90, longitude: 180, postalCode: null });
  });

  it('keeps the postal code of the address, read in capitals, and refuses one that is no postal code as InvalidPostalCode', () => {
    const brest = Location.create({ latitude: 48.39, longitude: -4.49, postalCode: ' 29200 ' });
    const london = Location.create({ latitude: 51.5, longitude: -0.12, postalCode: 'sw1a  1aa' });
    if (brest.isFailure() || london.isFailure()) throw new Error('expected both places');
    expect(brest.data.value.postalCode).toBe('29200');
    expect(london.data.value.postalCode).toBe('SW1A 1AA');
    for (const wrong of ['', 'Brest', '2', '12345678901', 29200, '29200%'])
      expect(Location.create({ latitude: 48.39, longitude: -4.49, postalCode: wrong }).error?.type).toBe(
        'InvalidPostalCode',
      );
    expect(Location.create({ latitude: 48.39, longitude: -4.49, postalCode: null }).data?.value.postalCode).toBeNull();
  });

  it('is another place with another postal code, the point the same', () => {
    const at = (postalCode: string) => Location.create({ latitude: 48.39, longitude: -4.49, postalCode }).data!;
    expect(at('29200').equals(at('29200'))).toBe(true);
    expect(at('29200').equals(at('29000'))).toBe(false);
  });

  it('refuses a latitude above 90 or below -90, and a longitude above 180 or below -180', () => {
    expect(Location.create({ latitude: 90.5, longitude: 0 }).isFailure()).toBe(true);
    expect(Location.create({ latitude: -91, longitude: 0 }).isFailure()).toBe(true);
    expect(Location.create({ latitude: 0, longitude: 180.1 }).isFailure()).toBe(true);
    expect(Location.create({ latitude: 0, longitude: -181 }).isFailure()).toBe(true);
  });

  it('refuses what is not a finite number of degrees', () => {
    for (const raw of ['10', NaN, Infinity, null, undefined]) {
      expect(Location.create({ latitude: raw, longitude: 0 }).isFailure()).toBe(true);
      expect(Location.create({ latitude: 0, longitude: raw }).isFailure()).toBe(true);
    }
  });

  it('is equal to another place of the same coordinates only', () => {
    const a = Location.create({ latitude: 38.72, longitude: -9.14 });
    const same = Location.create({ latitude: 38.72, longitude: -9.14 });
    const other = Location.create({ latitude: 38.72, longitude: -9.15 });
    if (a.isFailure() || same.isFailure() || other.isFailure()) throw new Error('expected places');
    expect(a.data.equals(same.data)).toBe(true);
    expect(a.data.equals(other.data)).toBe(false);
  });
});
