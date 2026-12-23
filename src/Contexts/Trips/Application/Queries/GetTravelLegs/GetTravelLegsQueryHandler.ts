import { QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ITripRoutes } from '@Contexts/Trips/Application/Ports/ITripRoutes';
import { estimatedLeg, isLegPoint, LEG_MODES, LegMode, LegPoint, TripLeg } from '@Contexts/Trips/Domain/Trip/TripLegs';
import { InvalidLegs } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** At most ten points in turn, nine legs: a trip's stages (plan_trip plans eight). */
export const MAX_LEG_POINTS = 10;

/** The points of a journey in turn, a point unknown as null; the mode, driving unless said. */
export type GetTravelLegsQuery = { points: (LegPoint | null)[]; mode?: string };

/**
 * The legs of a journey through points in turn (ADR 229): for each point to the next, its distance and its duration, measured by the
 * route service when one answers for the mode, estimated as the crow flies otherwise, and said so (`source`, `estimated`). A leg with a
 * point unknown has no figure. Anyone may ask: it reads no one's trip. Refused InvalidLegs.
 */
export class GetTravelLegsQueryHandler extends QueryHandler<ITripRoutes, GetTravelLegsQuery, IResult<TripLeg[]>> {
  async execute(query: GetTravelLegsQuery): Promise<IResult<TripLeg[]>> {
    const mode = (query.mode ?? 'driving') as LegMode;
    if (!LEG_MODES.includes(mode)) return Result.fail(new InvalidLegs('are driving, cycling, walking or transit'));
    const points = query.points ?? [];
    if (points.length < 2 || points.length > MAX_LEG_POINTS)
      return Result.fail(new InvalidLegs(`join 2 to ${MAX_LEG_POINTS} points`));
    if (points.some(point => point !== null && !isLegPoint(point)))
      return Result.fail(new InvalidLegs('join points of a latitude and a longitude'));

    const legs = points.slice(1).map((to, i) => estimatedLeg(points[i], to, mode));
    // The service measures the legs whose two points are known, through those points in turn.
    const known = legs.map((_, i) => (points[i] && points[i + 1] ? i : -1)).filter(i => i >= 0);
    for (const run of runsOf(known)) {
      const through = [...run.map(i => points[i]!), points[run[run.length - 1] + 1]!];
      const measured = await this.queries.legsThrough(through, mode);
      if (measured.isFailure()) continue;
      run.forEach((leg, j) => {
        const answer = measured.data[j];
        if (answer) legs[leg] = { ...answer, mode, source: 'openrouteservice', estimated: false };
      });
    }
    return Result.ok(legs);
  }
}

/** Consecutive legs, as runs: a journey through points in turn is one request per run of known points. */
function runsOf(legs: number[]): number[][] {
  const runs: number[][] = [];
  for (const leg of legs) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === leg - 1) last.push(leg);
    else runs.push([leg]);
  }
  return runs;
}
