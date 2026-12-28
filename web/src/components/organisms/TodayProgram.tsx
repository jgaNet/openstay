import { useEffect } from 'preact/hooks';

import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import type { Stage, Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { pageLink, useTravellerToday } from '@web/stores/travellerToday';
import { useTrip } from '@web/stores/trip';

/** The trip read whole on a day of it, for its visits and their actions (the dashboard keeps its own title); null until read. */
export function useWholeTrip(trip: Trip, during: boolean) {
  const whole = useTrip(state => (state.trip?.id === trip.id ? state.trip : null));
  useEffect(() => {
    if (!during) return;
    const { auth, command } = useTravellerToday.getState();
    if (!auth || !command) return;
    const trips = useTrip.getState();
    trips.setup(auth, command);
    const title = document.title;
    if (trips.trip?.id !== trip.id) void trips.open(trip.id).then(() => (document.title = title));
  }, [trip.id, during]);
  return whole;
}

/**
 * What is planned today, on a day of the trip (Akoste's today, never the device's): the day's visits as « Jour par jour » shows
 * them, by their time, with the same actions (the way there, move, booked, remove); the trip is read whole for them, and the
 * dashboard read again once one changed. Nothing planned, said, with what to do around the stage one touch away. Outside the
 * trip's days, nothing.
 */
export function TodayProgram({ trip, now, stage }: { trip: Trip; now: TripNow; stage: Stage | null }) {
  const W = todayWords();
  const day = now.today;
  const during = day >= trip.from && day <= trip.to;
  const whole = useWholeTrip(trip, during);
  if (!during) return null;
  const visits = (whole?.visits ?? [])
    .filter(v => v.day === day)
    .sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.title.localeCompare(b.title));
  return (
    <section class="today-card tt-program" id="program" aria-labelledby="program-title" aria-busy={!whole}>
      <h2 id="program-title">{W.programTitle}</h2>
      {!whole ? null : visits.length === 0 ? (
        <>
          <p class="today-none">{W.programNone}</p>
          {stage && (
            <button
              type="button"
              class="pill-btn"
              data-action="program-find"
              onClick={() =>
                useTravellerToday.getState().openSheet({ stageId: stage.id, mode: 'search', scope: 'all' })
              }
            >
              {W.programFind}
            </button>
          )}
        </>
      ) : (
        <ul class="trip-visits">
          {visits.map(v => (
            <TripVisitItem key={v.id} visit={v} />
          ))}
        </ul>
      )}
      <a href={pageLink('trips/', {}, trip.id)} data-nav-keep>
        {W.programAll} →
      </a>
    </section>
  );
}
