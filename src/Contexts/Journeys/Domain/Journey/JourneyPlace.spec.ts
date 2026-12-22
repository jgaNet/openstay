import { JourneyPlace } from './JourneyPlace';

const typeOf = (result: { error?: unknown }) => (result.error as { type?: string } | undefined)?.type;

describe('JourneyPlace', () => {
  it('keeps a trimmed label, with coordinates or without', () => {
    expect(JourneyPlace.create({ label: '  Biarritz ' }).data?.value).toEqual({
      label: 'Biarritz',
      latitude: null,
      longitude: null,
    });
    expect(JourneyPlace.create({ label: 'Biarritz', latitude: 43.48, longitude: -1.56 }).data?.value).toEqual({
      label: 'Biarritz',
      latitude: 43.48,
      longitude: -1.56,
    });
  });

  it('refuses InvalidJourneyPlace an empty or too long label, a latitude without a longitude, coordinates out of range', () => {
    expect(typeOf(JourneyPlace.create({ label: '   ' }))).toBe('InvalidJourneyPlace');
    expect(typeOf(JourneyPlace.create({ label: 'x'.repeat(121) }))).toBe('InvalidJourneyPlace');
    expect(typeOf(JourneyPlace.create({ label: 'Biarritz', latitude: 43.48 }))).toBe('InvalidJourneyPlace');
    expect(typeOf(JourneyPlace.create({ label: 'Biarritz', latitude: 91, longitude: 0 }))).toBe('InvalidJourneyPlace');
    expect(typeOf(JourneyPlace.create({ label: 'Biarritz', latitude: 0, longitude: -181 }))).toBe(
      'InvalidJourneyPlace',
    );
  });

  it('is equal to a place of the same label and coordinates, and to no other', () => {
    const place = JourneyPlace.create({ label: 'Biarritz', latitude: 43.48, longitude: -1.56 }).data!;
    expect(place.equals(JourneyPlace.create({ label: 'Biarritz ', latitude: 43.48, longitude: -1.56 }).data!)).toBe(
      true,
    );
    expect(place.equals(JourneyPlace.create({ label: 'Biarritz' }).data!)).toBe(false);
  });
});
