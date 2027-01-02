import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripFeatures } from '@Contexts/Trips/Application/Ports/ITripFeatures';
import { ITripSights } from '@Contexts/Trips/Application/Ports/ITripSights';
import { EVENTS_SOURCE } from '@Contexts/Trips/Application/Queries/GetStageEvents/GetStageEventsQueryHandler';
import { InvalidWalkPoint, WalkModeNotOpen } from '@Contexts/Trips/Domain/Agenda/AgendaExceptions';
import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { WalkPlacesView } from '@Contexts/Trips/Domain/Agenda/ReadModels';
import { sightKindOf } from '@Contexts/Trips/Domain/Trip/LocalEvents';

export type GetWalkPlacesQuery = { lat: number; lng: number; lang?: string };

/** How far around the walker the places are asked: a kilometre and a half, a quarter of an hour's walk. */
export const WALK_AROUND_KM = 1.5;
/** How many places at most, the nearest first. */
export const WALK_PLACES = 60;

/** The distance in metres between two points. */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/**
 * The places a walk tells around a walker (ADR 245): the sites Akoste knows within a kilometre and a half (ADR 189), places to eat
 * left out, the nearest first, each with its point and its summary in the reader's language. The walk mode is reserved first: an
 * account it is not open to is refused WalkModeNotOpen. Refused InvalidWalkPoint, TourismNotConfigured or TourismUnavailable.
 */
export class GetWalkPlacesQueryHandler extends QueryHandler<
  IAgendaQueries,
  GetWalkPlacesQuery,
  IResult<WalkPlacesView>
> {
  constructor(
    queries: IAgendaQueries,
    private readonly sights: ITripSights,
    private readonly features: ITripFeatures,
  ) {
    super(queries);
  }

  async execute(query: GetWalkPlacesQuery, context: ExecutionContext): Promise<IResult<WalkPlacesView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.features.isOpenTo('walk-mode', caller.data.value))) return Result.fail(new WalkModeNotOpen());
    const { lat, lng } = query;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return Result.fail(new InvalidWalkPoint());
    }
    const at = { lat, lng };
    const found = await this.sights.sightsAround(at, WALK_AROUND_KM, 'sites', query.lang === 'en' ? 'en' : 'fr');
    if (found.isFailure()) return Result.fail(found.error);
    const places = found.data
      .map(sight => ({ sight, d: metres(at, sight.place) }))
      .filter(({ sight, d }) => d <= WALK_AROUND_KM * 1000 && sightKindOf(sight.classes) !== 'meal')
      .sort((a, b) => a.d - b.d || a.sight.id.localeCompare(b.sight.id))
      .slice(0, WALK_PLACES)
      .map(({ sight }) => ({
        id: sight.id,
        title: sight.title,
        kind: sightKindOf(sight.classes),
        summary: sight.summary,
        place: sight.place,
        imageUrl: sight.imageUrl,
        url: sight.url,
      }));
    return Result.ok({ places, source: EVENTS_SOURCE });
  }
}
