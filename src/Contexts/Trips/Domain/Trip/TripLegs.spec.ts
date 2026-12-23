import { estimatedLeg, isLegPoint } from './TripLegs';

/** A leg estimated as the crow flies (ADR 229): said estimated, stretched to the way travelled, at the mode's pace. */
const AVIGNON = { lat: 43.9493, lng: 4.8055 };
const AIX = { lat: 43.5297, lng: 5.4474 };

describe('A leg estimated as the crow flies', () => {
  it('stretches the straight line to the way travelled and times it at the mode’s pace, rounded up to five minutes, said estimated', () => {
    // Avignon to Aix is about 70 km as the crow flies: about 90 km by road, a little over an hour and a quarter.
    expect(estimatedLeg(AVIGNON, AIX, 'driving')).toEqual({
      distanceKm: 90,
      minutes: 80,
      mode: 'driving',
      source: 'crowFlies',
      estimated: true,
    });
    expect(estimatedLeg(AVIGNON, AIX, 'cycling').minutes).toBe(335);
    expect(estimatedLeg(AVIGNON, AVIGNON, 'walking')).toMatchObject({ distanceKm: 0, minutes: 5 });
  });

  it('has no figure for a leg whose point is unknown, and knows a point by its latitude and longitude', () => {
    expect(estimatedLeg(AVIGNON, null, 'driving')).toEqual({
      distanceKm: null,
      minutes: null,
      mode: 'driving',
      source: 'crowFlies',
      estimated: true,
    });
    expect([
      isLegPoint(AIX),
      isLegPoint({ lat: 91, lng: 0 }),
      isLegPoint({ lat: '43', lng: 5 }),
      isLegPoint(null),
    ]).toEqual([true, false, false, false]);
  });
});
