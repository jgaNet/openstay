import { TileMap } from '@web/components/molecules/TileMap';
import { TripVisitCard } from '@web/components/molecules/TripVisitCard';
import type { PlannedDay, PlannedVisit, Tiles, TripHost } from '@web/lib/tripView';

/**
 * Visits by day, under the day's date, as the assistant's view draws them: the day's map from the tiles the answer gives (ADR
 * 187) and its route, when plan_trip answers them, then each visit a card, so that a phone does not run them together.
 */
export function TripVisitDays({
  visits,
  days,
  tiles,
  host,
}: {
  visits: PlannedVisit[];
  days: PlannedDay[];
  tiles: Tiles | null;
  host: TripHost;
}) {
  const { t } = host;
  return (
    <>
      {[...new Set(visits.map(visit => visit.day))].map(day => {
        const found = days.find(each => each && each.day === day);
        const points = (found && Array.isArray(found.points) ? found.points : []).filter(
          point => point && Number.isFinite(point.lat) && Number.isFinite(point.lng),
        );
        return (
          <div class="visit-day" key={day}>
            <h4>{host.long(day)}</h4>
            {found && tiles && points.length ? (
              <TileMap
                points={points}
                tiles={tiles}
                label={t.dayMap(points.map(point => (point.n ? `${point.n}. ${point.label}` : point.label)))}
              />
            ) : null}
            {found && typeof found.route === 'string' ? (
              <p class="day-route">
                <button type="button" data-day-route={day} onClick={() => void host.open(found.route!)}>
                  {t.dayRoute}
                </button>
              </p>
            ) : null}
            <ul class="visits">
              {visits
                .filter(visit => visit.day === day)
                .map(visit => (
                  <TripVisitCard key={visit.id} visit={visit} host={host} />
                ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}
