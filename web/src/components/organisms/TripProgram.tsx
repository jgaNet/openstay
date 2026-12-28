import { MapBox } from '@web/components/atoms/MapBox';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripBookingLine } from '@web/components/molecules/TripBookingLine';
import { TripVisitItem } from '@web/components/organisms/TripVisitItem';
import { formatDay, longDay } from '@web/lib/agenda';
import { lang, words } from '@web/lib/akoste';
import { akosteMap } from '@web/lib/akosteMap';
import { arrivals, dayPlan, daysOf, departures, endsOf, journeyOf, stageOn, type Trip } from '@web/lib/trip';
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

/** The words of a stretch of free days, in the page's language. */
const QUIET = {
  fr: { free: '{n} jours libres', range: 'du {from} au {to}' },
  en: { free: '{n} free days', range: '{from} to {to}' },
};

/** At least this many days in a row with nothing in them fold into one line. */
const QUIET_RUN = 3;

/**
 * The trip's days in runs: a day with something in it (a visit, an arrival, a departure) stands alone; several free days in a row
 * at one stage are one run, drawn as a dotted line, so that two days far apart show the time between them instead of a column of empty days.
 */
function runsOf(trip: Trip): string[][] {
  const quiet = (d: string) =>
    !trip.visits.some(v => v.day === d) && !arrivals(trip, d).length && !departures(trip, d).length;
  const runs: string[][] = [];
  for (const d of daysOf(trip.from, trip.to)) {
    const last = runs.at(-1);
    const prev = last?.at(-1);
    if (last && prev && quiet(d) && quiet(prev) && stageOn(trip, d)?.id === stageOn(trip, prev)?.id) last.push(d);
    else runs.push([d]);
  }
  return runs.flatMap(run => (run.length >= QUIET_RUN ? [run] : run.map(d => [d])));
}

/**
 * Free days in a row: a dotted line in the column of days, nothing more, so that two days far apart look far apart; a screen
 * reader hears how many days pass. They are added to from « + Ajouter », which asks the day.
 */
function TripQuietDays({ trip, days, last }: { trip: Trip; days: string[]; last: boolean }) {
  const T = words();
  const q = QUIET[lang()];
  const short = (d: string) => formatDay(d, T.locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const stage = stageOn(trip, days[0]!);
  const place = stage?.place.name;
  // At the end of the trip a dotted line leads nowhere: the free days are said, with what to add to them.
  if (last)
    return (
      <li class="trip-day trip-quiet-end" data-quiet={days[0]}>
        <button
          type="button"
          class="trip-gap"
          data-action="quiet-add"
          aria-haspopup="dialog"
          onClick={() => {
            useAlert.getState().hide();
            useTrip
              .getState()
              .openSheet({ day: stage ? days[0]! : null, stageId: stage?.id ?? null, mode: stage ? 'menu' : 'stage' });
          }}
        >
          <span>
            {q.free.replace('{n}', String(days.length))}{' '}
            {q.range.replace('{from}', short(days[0]!)).replace('{to}', short(days.at(-1)!))}
            {place ? ` · ${place}` : ''}
          </span>{' '}
          <b>+ {T.add}</b>
        </button>
      </li>
    );
  return (
    <li class="days-gap trip-quiet" data-quiet={days[0]}>
      <span class="sr-only">
        {q.free.replace('{n}', String(days.length))}{' '}
        {q.range.replace('{from}', short(days[0]!)).replace('{to}', short(days.at(-1)!))}
        {place ? ` · ${place}` : ''}
      </span>
    </li>
  );
}

/** The trip's days, one after the other, each short; several free days in a row a dotted line. */
export function TripDaysTab({ trip }: { trip: Trip }) {
  const T = words();
  return (
    <>
      <h2 id="program-title" class="sr-only">
        {T.program}
      </h2>
      <ol class="trip-days">
        {runsOf(trip).map((run, i, runs) =>
          run.length > 1 ? (
            <TripQuietDays key={run[0]} trip={trip} days={run} last={i === runs.length - 1} />
          ) : (
            <TripDay key={run[0]} trip={trip} day={run[0]!} />
          ),
        )}
      </ol>
    </>
  );
}

/** The trip on maps: its whole route, then each day whose visits are placed, with its map and its route. */
export function TripMapTab({ trip }: { trip: Trip }) {
  const T = words();
  // Where the one reading sets out from and goes after (the storm journey-ends): the first day starts there, the last ends there.
  const me = useTrip(state => state.me);
  const home = useTrip(state => state.home ?? null);
  const ends = endsOf(trip, me, home);
  const journey = trip.stages.length > 1 ? journeyOf(trip, ends) : null;
  const days = daysOf(trip.from, trip.to)
    .map(d => ({ d, plan: dayPlan(trip, d, ends) }))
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
