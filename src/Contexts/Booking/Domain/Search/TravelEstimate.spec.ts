import { adviceOf, directionsLink, estimateJourney } from '@Contexts/Booking/Domain/Search/TravelEstimate';

describe('TravelEstimate (ADR 178)', () => {
  it('drives 30 % farther than the line at 65 km/h, plus five minutes to set off and park', () => {
    expect(estimateJourney(50, 'driving', [])).toEqual({ minutes: 65, advice: [] });
  });

  it('cycles at 15 km/h and walks at 4.5 km/h, with no time to park', () => {
    expect(estimateJourney(10, 'cycling', []).minutes).toBe(52);
    expect(estimateJourney(3, 'walking', []).minutes).toBe(52);
  });

  it('winds and slows in the mountains, goes around water, and says so', () => {
    expect(estimateJourney(50, 'driving', ['ski-resort'])).toEqual({ minutes: 119, advice: ['Mountains'] });
    expect(estimateJourney(50, 'driving', ['lakeside'])).toEqual({ minutes: 72, advice: ['Water'] });
    expect(estimateJourney(50, 'driving', ['island']).advice).toEqual(['Island']);
  });

  it('slows a car in town, never a bike or a walker', () => {
    expect(estimateJourney(10, 'driving', ['city-centre'])).toEqual({ minutes: 25, advice: ['City'] });
    expect(estimateJourney(10, 'cycling', ['city-centre'])).toEqual({ minutes: 52, advice: [] });
    expect(adviceOf(['city', 'mountain-view'], 'walking')).toEqual(['Mountains']);
  });

  it('applies the longest detour and the slowest pace of several surroundings', () => {
    expect(estimateJourney(50, 'driving', ['mountains', 'lakeside', 'city'])).toEqual({
      minutes: 129,
      advice: ['Mountains', 'Water', 'City'],
    });
  });

  it('links a home whose exact place is kept to its surroundings only, about a kilometre', () => {
    expect(
      directionsLink(
        { latitude: 48.8566, longitude: 2.3522 },
        { latitude: 45.76432, longitude: 4.83571, withinMetres: 100 },
        'driving',
      ),
    ).toBe('https://www.google.com/maps/dir/?api=1&origin=48.85660,2.35220&destination=45.76,4.84&travelmode=driving');
  });

  it('links an exact place by the same mode', () => {
    expect(
      directionsLink({ latitude: 48.8566, longitude: 2.3522 }, { latitude: 45.764, longitude: 4.8357 }, 'transit'),
    ).toBe(
      'https://www.google.com/maps/dir/?api=1&origin=48.85660,2.35220&destination=45.76400,4.83570&travelmode=transit',
    );
  });
});
