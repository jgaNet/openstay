import { Result } from '@Architecture/Domain';

import { ITripRoutes } from '@Contexts/Trips/Application/Ports/ITripRoutes';
import { RoutesUnavailable } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { NoTripRoutes } from '@Contexts/Trips/Infrastructure/NoTripRoutes';
import { GetTravelLegsQueryHandler } from './GetTravelLegsQueryHandler';

/** A journey's legs (ADR 229): measured when the service answers, estimated as the crow flies otherwise, and said so. */
const AVIGNON = { lat: 43.9493, lng: 4.8055 };
const AIX = { lat: 43.5297, lng: 5.4474 };
const NICE = { lat: 43.7102, lng: 7.262 };

describe('The legs of a journey', () => {
  it('without a route service, estimates every leg as the crow flies and says so', async () => {
    const legs = await new GetTravelLegsQueryHandler(new NoTripRoutes()).execute({ points: [AVIGNON, AIX, NICE] });
    expect(legs.data!.map(leg => [leg.source, leg.estimated, leg.distanceKm !== null])).toEqual([
      ['crowFlies', true, true],
      ['crowFlies', true, true],
    ]);
  });

  it('with a route service, measures the legs whose points are known, run by run, and estimates the others', async () => {
    const asked: number[] = [];
    const routes: ITripRoutes = {
      async legsThrough(points) {
        asked.push(points.length);
        return Result.ok(points.slice(1).map(() => ({ distanceKm: 100.5, minutes: 75 })));
      },
    };
    const legs = await new GetTravelLegsQueryHandler(routes).execute({
      points: [AVIGNON, AIX, null, NICE, AVIGNON],
      mode: 'driving',
    });
    expect(asked).toEqual([2, 2]);
    expect(legs.data).toEqual([
      { distanceKm: 100.5, minutes: 75, mode: 'driving', source: 'openrouteservice', estimated: false },
      { distanceKm: null, minutes: null, mode: 'driving', source: 'crowFlies', estimated: true },
      { distanceKm: null, minutes: null, mode: 'driving', source: 'crowFlies', estimated: true },
      { distanceKm: 100.5, minutes: 75, mode: 'driving', source: 'openrouteservice', estimated: false },
    ]);
  });

  it('falls back to the estimate when the service does not answer', async () => {
    const routes: ITripRoutes = { legsThrough: async () => Result.fail(new RoutesUnavailable('status 503')) };
    const legs = await new GetTravelLegsQueryHandler(routes).execute({ points: [AVIGNON, AIX], mode: 'cycling' });
    expect(legs.data![0]).toMatchObject({ mode: 'cycling', source: 'crowFlies', estimated: true });
  });

  it('refuses a mode it does not know, fewer than 2 or more than 10 points, or a point that is not one, as InvalidLegs', async () => {
    const handler = new GetTravelLegsQueryHandler(new NoTripRoutes());
    for (const query of [
      { points: [AVIGNON, AIX], mode: 'flying' },
      { points: [AVIGNON] },
      { points: Array.from({ length: 11 }, () => AIX) },
      { points: [AVIGNON, { lat: 120, lng: 0 }] },
    ])
      expect((await handler.execute(query)).error?.type).toBe('InvalidLegs');
  });
});
