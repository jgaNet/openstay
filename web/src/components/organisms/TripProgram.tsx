import { BusyButton } from '@web/components/atoms/BusyButton';
import { MapBox } from '@web/components/atoms/MapBox';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripBookingLine } from '@web/components/molecules/TripBookingLine';
import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import { longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { akosteMap } from '@web/lib/akosteMap';
import { arrivals, dayPlan, daysOf, departures, located, stagesOn, type Trip } from '@web/lib/trip';
import { useTrip } from '@web/stores/trip';

/**
 * One day of the trip: who arrives and leaves where, its map and its route when its visits are placed, its visits by time; a day
 * with nothing planned offers what to do around the stage it is spent at.
 */
function TripDay({ trip, day: d }: { trip: Trip; day: string }) {
  const T = words();
  const staying = stagesOn(trip, d);
  const visits = trip.visits.filter(v => v.day === d).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const arriving = arrivals(trip, d);
  const leaving = departures(trip, d);
  const lines = [
    ...arriving.map(s => (
      <li class="trip-move" key={'in-' + s.id}>
        {T.arrive.replace('{place}', s.place.name)} · <TripBookingLine stage={s} />
      </li>
    )),
    ...leaving.map(s => (
      <li class="trip-move muted" key={'out-' + s.id}>
        {T.leave.replace('{place}', s.place.name)}
      </li>
    )),
    ...(arriving.length || leaving.length
      ? []
      : staying.map(s => (
          <li class="trip-move muted" key={'at-' + s.id}>
            {T.staying.replace('{place}', s.place.name)}
          </li>
        ))),
  ];
  const plan = dayPlan(trip, d);
  const around = visits.length ? null : [...staying, ...leaving].find(s => located(s.place));
  return (
    <li class="trip-day" data-day={d}>
      <h3>{longDay(d, T.locale)}</h3>{' '}
      {plan.points.length > 0 && (
        <MapBox
          class="trip-day-map"
          data-day-map={d}
          role="img"
          aria-label={T.dayMap.replace(
            '{places}',
            plan.points.map(p => (p.n ? `${p.n}. ${p.label}` : p.label)).join(', '),
          )}
          draw={box => akosteMap()?.itinerary(box, plan.points)}
        />
      )}{' '}
      {plan.route && (
        <p class="trip-day-route">
          <RouteLink href={plan.route} text={T.dayRoute} data-day-route="" />
        </p>
      )}{' '}
      {lines.length > 0 && <ul class="trip-moves">{lines}</ul>}{' '}
      {visits.length > 0 && (
        <ul class="trip-visits">
          {visits.map(visit => (
            <TripVisitItem key={visit.id} visit={visit} />
          ))}
        </ul>
      )}{' '}
      {around && (
        <p class="trip-day-find">
          <BusyButton
            class="link-btn"
            data-action="day-find"
            data-day={d}
            work={() => useTrip.getState().showDeck(around.id, 'events')}
          >
            {T.dayFind.replace('{place}', around.place.name)}
          </BusyButton>
        </p>
      )}
    </li>
  );
}

/** The plan, day by day. */
export function TripProgram({ trip }: { trip: Trip }) {
  const T = words();
  return (
    <section class="trip-section" aria-labelledby="program-title">
      <h2 id="program-title">{T.program}</h2>
      <ol class="trip-days">
        {daysOf(trip.from, trip.to).map(d => (
          <TripDay key={d} trip={trip} day={d} />
        ))}
      </ol>
    </section>
  );
}
