import { exactLocation, HOME_WITHIN_METRES, movedPoint, publicLocation } from './LocationAsRead';

/** The distance between two points on the Earth's mean radius, in metres (haversine). */
function metresBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const ids = Array.from({ length: 2000 }, (_, index) => `listing-${index}-${(index * 7919).toString(36)}`);

describe('A listing point as it is read (ADR 115)', () => {
  it('answers a home moved from the point its host set, by at most a hundred metres, over many ids and places', () => {
    const places = [
      { latitude: 38.72, longitude: -9.14 },
      { latitude: 0, longitude: 0 },
      { latitude: -33.86, longitude: 151.21 },
      { latitude: 64.14, longitude: -21.94 },
      { latitude: 89.9995, longitude: 179.9999 },
      { latitude: -89.9999, longitude: -179.9999 },
    ];
    for (const point of places) {
      for (const id of ids) {
        const read = publicLocation(id, point, false);
        expect(read.withinMetres).toBe(HOME_WITHIN_METRES);
        expect(Math.abs(read.latitude)).toBeLessThanOrEqual(90);
        expect(Math.abs(read.longitude)).toBeLessThanOrEqual(180);
        expect(metresBetween(point, read)).toBeLessThanOrEqual(HOME_WITHIN_METRES);
      }
    }
  });

  it('moves a home: the point answered is not the point set', () => {
    const point = { latitude: 38.72, longitude: -9.14 };
    for (const id of ids.slice(0, 200)) {
      expect(metresBetween(point, publicLocation(id, point, false))).toBeGreaterThan(10);
    }
  });

  it('answers the same moved point for the same listing every time, and other points for other listings', () => {
    const point = { latitude: 41.15, longitude: -8.61 };
    expect(movedPoint('listing-a', point)).toEqual(movedPoint('listing-a', { ...point }));
    expect(publicLocation('listing-a', point, false)).toEqual(publicLocation('listing-a', point, false));
    const answered = new Set(ids.slice(0, 200).map(id => JSON.stringify(movedPoint(id, point))));
    expect(answered.size).toBeGreaterThan(190);
  });

  it('answers a unit of a room type exactly, within 0 metres', () => {
    const point = { latitude: 41.15, longitude: -8.61 };
    expect(publicLocation('unit-1', point, true)).toEqual({ latitude: 41.15, longitude: -8.61, withinMetres: 0 });
  });

  it('answers its host the point exactly, within 0 metres', () => {
    expect(exactLocation({ latitude: 38.72, longitude: -9.14 })).toEqual({
      latitude: 38.72,
      longitude: -9.14,
      withinMetres: 0,
    });
  });
});
