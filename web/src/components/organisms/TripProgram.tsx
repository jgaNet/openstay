import { MapBox } from '@web/components/atoms/MapBox';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripBookingLine } from '@web/components/molecules/TripBookingLine';
import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import { longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { akosteMap } from '@web/lib/akosteMap';
import { arrivals, dayPlan, daysOf, departures, stageOn, through, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/** The place a day is spent at, in its header: where it is slept, or the way from one stage to the next. */
function dayWhere(trip: Trip, d: string): string {
  const leaving = departures(trip, d)[0];
  const arriving = arrivals(trip, d)[0];
  if (leaving && arriving) return `${leaving.place.name} → ${arriving.place.name}`;
  return stageOn(trip, d)?.place.name ?? '';
}

/**
 * One day of the trip, short: where it is spent, who arrives and leaves, its visits one line each (a visit touched opens its
 * gestures); a day with nothing planned offers to add to it.
 */
function TripDay({ trip, day: d }: { trip: Trip; day: string }) {
  const T = words();
  const visits = trip.visits.filter(v => v.day === d).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const arriving = arrivals(trip, d);
  const leaving = departures(trip, d);
  const at = stageOn(trip, d);
  return (
    <li class="trip-day" data-day={d}>
      <div class="trip-day-head">
        <h3>{longDay(d, T.locale)}</h3> <span class="muted">{dayWhere(trip, d)}</span>
      </div>{' '}
      {(arriving.length > 0 || leaving.length > 0) && (
        <ul class="trip-moves">
          {leaving.map(s => (
            <li class="trip-move muted" key={'out-' + s.id}>
              {T.leave.replace('{place}', s.place.name)}
            </li>
          ))}
          {arriving.map(s => (
            <li class="trip-move" key={'in-' + s.id}>
              {T.arrive.replace('{place}', s.place.name)} · <TripBookingLine stage={s} />
            </li>
          ))}
        </ul>
      )}{' '}
      {visits.length > 0 && (
        <ul class="trip-visits">
          {visits.map(visit => (
            <TripVisitItem key={visit.id} visit={visit} />
          ))}
        </ul>
      )}{' '}
      {at && (
        <button
          type="button"
          class={visits.length ? 'trip-day-add' : 'trip-day-add empty'}
          data-action="day-add"
          data-day={d}
          aria-haspopup="dialog"
          onClick={() => {
            useAlert.getState().hide();
            useTrip.getState().openSheet({ day: d, stageId: at.id, mode: 'menu' });
          }}
        >
          <span>{visits.length ? '' : T.dayFree.replace('{place}', at.place.name)}</span>{' '}
          <b>
            + {T.add}
            <span class="sr-only"> · {longDay(d, T.locale)}</span>
          </b>
        </button>
      )}
    </li>
  );
}

/** The trip's days, one after the other, each short. */
export function TripDaysTab({ trip }: { trip: Trip }) {
  const T = words();
  return (
    <>
      <h2 id="program-title" class="sr-only">
        {T.program}
      </h2>
      <ol class="trip-days">
        {daysOf(trip.from, trip.to).map(d => (
          <TripDay key={d} trip={trip} day={d} />
        ))}
      </ol>
    </>
  );
}

/** The trip on maps: its whole route, then each day whose visits are placed, with its map and its route. */
export function TripMapTab({ trip }: { trip: Trip }) {
  const T = words();
  const journey = trip.stages.length > 1 ? through(trip.stages.map(stage => stage.place)) : null;
  const days = daysOf(trip.from, trip.to)
    .map(d => ({ d, plan: dayPlan(trip, d) }))
    .filter(({ plan }) => plan.points.length > 0);
  return (
    <>
      <h2 id="map-title" class="sr-only">
        {T.tabs.map}
      </h2>
      {journey && (
        <p class="trip-journey">
          <RouteLink
            href={journey}
            text={T.journeyRoute.replace('{n}', String(trip.stages.length))}
            data-journey-route=""
          />
        </p>
      )}
      {days.length ? (
        <ol class="trip-maps">
          {days.map(({ d, plan }) => (
            <li class="trip-day" data-day-maps={d} key={d}>
              <div class="trip-day-head">
                <h3>{longDay(d, T.locale)}</h3> <span class="muted">{dayWhere(trip, d)}</span>
              </div>{' '}
              <MapBox
                class="trip-day-map"
                data-day-map={d}
                role="img"
                aria-label={T.dayMap.replace(
                  '{places}',
                  plan.points.map(p => (p.n ? `${p.n}. ${p.label}` : p.label)).join(', '),
                )}
                draw={box => akosteMap()?.itinerary(box, plan.points)}
              />{' '}
              {plan.route && (
                <p class="trip-day-route">
                  <RouteLink href={plan.route} text={T.dayRoute} data-day-route="" />
                </p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p class="muted" data-no-maps>
          {T.noMaps}
        </p>
      )}
    </>
  );
}
