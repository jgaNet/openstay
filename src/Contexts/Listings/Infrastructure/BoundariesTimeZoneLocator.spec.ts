import { BoundariesTimeZoneLocator } from './BoundariesTimeZoneLocator';

describe('the zone a point is in, from the time zones’ boundaries', () => {
  const zones = new BoundariesTimeZoneLocator();

  it('finds the zone of a home overseas, in a country of several zones, and in mainland France', async () => {
    expect(await zones.zoneAt(-21.115, 55.536)).toBe('Indian/Reunion');
    expect(await zones.zoneAt(16.24, -61.53)).toBe('America/Guadeloupe');
    expect(await zones.zoneAt(34.05, -118.24)).toBe('America/Los_Angeles');
    expect(await zones.zoneAt(28.12, -15.43)).toBe('Atlantic/Canary');
    expect(await zones.zoneAt(46.15, -1.15)).toBe('Europe/Paris');
  });

  it('knows no zone for a point that is not one', async () => {
    expect(await zones.zoneAt(91, 0)).toBeNull();
  });
});
