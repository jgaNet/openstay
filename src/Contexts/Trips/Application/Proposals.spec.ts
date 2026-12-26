import { Result } from '@Architecture/Domain';

import { TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { ForecastDay, ITripWeather, TripForecast } from '@Contexts/Trips/Application/Ports/ITripWeather';

import { checksOf, forecastOver, nearestDryFirst, placeNow, proposeEvents, proposeSights } from './Proposals';

/**
 * What is proposed to do (the storm fresh-proposals): never what is kept, whatever its day, nor what the caller passed, nor what is
 * over at the place's own time; each with the weather of its day, an outing out of doors under rain after the others of its day.
 */
const AT = { lat: 46.16, lng: -1.15 };
const NOW = new Date('2027-07-10T14:30:00Z');

const event = (id: string, given: Partial<TripEvent> = {}): TripEvent => ({
  id,
  title: `Event ${id}`,
  summary: null,
  classes: ['Concert'],
  firstDay: '2027-07-10',
  lastDay: '2027-07-10',
  startTime: null,
  endTime: null,
  place: { name: 'Old port', lat: 46.16, lng: -1.15 },
  imageUrl: null,
  url: null,
  publisher: null,
  ...given,
});

const sight = (id: string, given: Partial<TripSight> = {}): TripSight => ({
  id,
  title: `Place ${id}`,
  summary: null,
  classes: ['Museum'],
  place: { name: 'Old port', lat: 46.16, lng: -1.15 },
  hours: [],
  imageUrl: null,
  url: null,
  publisher: null,
  ...given,
});

const day = (on: string, sky: ForecastDay['sky']): ForecastDay => ({
  day: on,
  sky,
  minC: 14,
  maxC: 22,
  rainChance: sky === 'rain' ? 90 : 10,
  windKmh: null,
  sunrise: null,
  sunset: null,
});

const forecast = (days: ForecastDay[], utcOffsetSeconds = 0): TripForecast => ({
  timeZone: 'Europe/Paris',
  utcOffsetSeconds,
  days,
  hours: [],
});

const ids = (proposed: { id: string; day: string }[]) => proposed.map(p => `${p.id}@${p.day}`);

describe('Proposals (the storm fresh-proposals)', () => {
  it('proposes nothing already kept, whatever its day, nor what the caller passed', () => {
    const found = [
      event('e-1', { url: 'https://kept' }),
      event('e-2', { title: 'Kept later' }),
      event('e-3'),
      event('e-4'),
    ];
    const kept = [
      { url: 'https://kept', title: 'Another title', day: '2027-08-01' },
      { url: null, title: 'kept later', day: '2027-08-02' },
    ];
    const proposed = proposeEvents(found, AT, '2027-07-10', '2027-07-12', kept, checksOf(['e-4'], NOW, null));
    expect(ids(proposed)).toEqual(['e-3@2027-07-10']);
  });

  it('moves an outing over today to its next day among those asked, drops it when it has none, and marks one under way', () => {
    const found = [
      event('ended', { startTime: '10:00', endTime: '12:00', lastDay: '2027-07-11' }),
      event('ended-last-day', { startTime: '10:00', endTime: '12:00' }),
      event('started-no-end', { startTime: '14:00' }),
      event('under-way', { startTime: '14:00', endTime: '18:00' }),
      event('tonight', { startTime: '21:00' }),
      event('past-midnight', { startTime: '22:00', endTime: '02:00' }),
      event('all-day'),
    ];
    const proposed = proposeEvents(found, AT, '2027-07-10', '2027-07-12', [], checksOf([], NOW, null));
    expect(ids(proposed)).toEqual([
      'under-way@2027-07-10',
      'tonight@2027-07-10',
      'past-midnight@2027-07-10',
      'all-day@2027-07-10',
      'ended@2027-07-11',
    ]);
    expect(proposed.filter(p => p.underway).map(p => p.id)).toEqual(['under-way']);
    // Over today, the outing can still be done on its next day only; chosen when it is kept.
    expect(proposed.find(p => p.id === 'ended')!.days).toEqual(['2027-07-11']);
  });

  it('gives an outing over several days the days it can still be done on, among those asked', () => {
    const found = [event('festival', { firstDay: '2027-07-01', lastDay: '2027-08-31' })];
    const [festival] = proposeEvents(found, AT, '2027-07-10', '2027-07-12', [], checksOf([], NOW, null));
    expect([festival.day, festival.days]).toEqual(['2027-07-10', ['2027-07-10', '2027-07-11', '2027-07-12']]);
  });

  it('reads the hour at the place: an outing ended at 16:00 local is over at 14:30 UTC in UTC+2', () => {
    const found = [event('e-1', { startTime: '15:00', endTime: '16:00' })];
    const local = forecast([day('2027-07-10', 'clear')], 2 * 3600);
    expect(placeNow(NOW, local)).toEqual({ day: '2027-07-10', time: '16:30' });
    expect(proposeEvents(found, AT, '2027-07-10', '2027-07-10', [], checksOf([], NOW, null))).toHaveLength(1);
    expect(proposeEvents(found, AT, '2027-07-10', '2027-07-10', [], checksOf([], NOW, local))).toEqual([]);
  });

  it('gives each outing the weather of its day, and puts one out of doors under rain after the others of its day', () => {
    const found = [
      event('walk', { classes: ['WalkingTour'], startTime: '16:00', firstDay: '2027-07-11', lastDay: '2027-07-11' }),
      event('concert', { startTime: '21:00', firstDay: '2027-07-11', lastDay: '2027-07-11' }),
      event('far', { firstDay: '2027-07-20', lastDay: '2027-07-20' }),
    ];
    const checks = checksOf([], NOW, forecast([day('2027-07-10', 'clear'), day('2027-07-11', 'rain')]));
    const proposed = proposeEvents(found, AT, '2027-07-10', '2027-07-20', [], checks);
    expect(proposed.map(p => [p.id, p.weather?.sky ?? null, p.wet])).toEqual([
      ['concert', 'rain', false],
      ['walk', 'rain', true],
      ['far', null, false],
    ]);
    expect(proposed[0].weather).toEqual({ sky: 'rain', minC: 14, maxC: 22, rainChance: 90 });
  });

  it('does not propose a place today once it has closed, nor one passed, and puts a place out of doors under rain last', () => {
    const hours = [{ from: null, through: null, weekdays: [], opens: '09:00', closes: '12:00' }];
    const found = [
      sight('closed-for-today', { hours, place: { name: 'Near', lat: 46.16, lng: -1.15 } }),
      sight('park', { classes: ['ParkAndGarden'], place: { name: 'Near', lat: 46.16, lng: -1.15 } }),
      sight('museum', { place: { name: 'Far', lat: 46.2, lng: -1.15 } }),
      sight('passed'),
    ];
    const checks = checksOf(['passed'], NOW, forecast([day('2027-07-10', 'thunderstorm')]));
    const proposed = proposeSights(found, AT, ['2027-07-10'], [], 10, new Set(), checks).sort(nearestDryFirst);
    expect(proposed.map(p => [p.id, p.wet])).toEqual([
      ['museum', false],
      ['park', true],
    ]);
  });

  it('reads a forecast only for days it covers, and answers without one when it fails', async () => {
    const asked: number[] = [];
    const weather = (fails = false): ITripWeather => ({
      async forecastAt(_point, days) {
        asked.push(days);
        return fails
          ? Result.fail({ type: 'WeatherUnavailable' } as never)
          : Result.ok(forecast([day('2027-07-10', 'clear')]));
      },
    });
    expect(await forecastOver(weather(), AT, NOW, '2027-07-10', '2027-07-12')).not.toBeNull();
    expect(await forecastOver(weather(), AT, NOW, '2027-07-10', '2027-08-30')).not.toBeNull();
    expect(await forecastOver(weather(), AT, NOW, '2027-07-17', '2027-07-20')).toBeNull();
    expect(await forecastOver(weather(), AT, NOW, '2027-07-01', '2027-07-09')).toBeNull();
    expect(await forecastOver(weather(true), AT, NOW, '2027-07-10', '2027-07-12')).toBeNull();
    expect(asked).toEqual([3, 7, 3]);
  });
});
