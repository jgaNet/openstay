import { IconSvg } from '@web/components/atoms/IconSvg';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import { ROUTE_ICON, type PlannedVisit, type TripHost } from '@web/lib/tripView';

/**
 * A visit of the trip, as the assistant's view draws it: a card whose body is a button that asks the conversation about the visit
 * in detail — its kind as an icon and a colour, its time and duration, its title, place and note on the card's whole width,
 * whether it is to book or booked — and the route to its place below, opened by the host. The site's page draws a visit to
 * change (TripVisitItem: its link, marking it booked, removing it, the route in a new tab); this one only asks.
 */
export function TripVisitCard({ visit, host }: { visit: PlannedVisit; host: TripHost }) {
  const { t } = host;
  const kind = kindOf(visit);
  const where = (visit.place && visit.place.name) || visit.title;
  return (
    <li data-visit={visit.id} data-kind={kind} class={`k-${kind}`}>
      <button
        type="button"
        class="visit-open"
        title={t.visitMore(visit.title)}
        onClick={() =>
          void host.ask(t.visitAsk(visit.title, visit.place && visit.place.name, host.long(visit.day), visit.time))
        }
      >
        <span class="kind" role="img" aria-label={t.kinds[kind]}>
          <IconSvg path={KIND_ICONS[kind]} />
        </span>
        <span class="when">
          <b>{visit.time || t.allDay}</b>
          {visit.duration ? <small>{t.minutes(Number(visit.duration))}</small> : null}
          <span class="kind-name" aria-hidden="true">
            {t.kinds[kind]}
          </span>
        </span>
        <span class="what">
          <span class="title">{visit.title}</span>
          {visit.place && visit.place.name ? <span class="place">{visit.place.name}</span> : null}
          {visit.note ? <span class="note">{visit.note}</span> : null}
          {visit.reservation === 'needed' ? (
            <span class="resa needed" data-resa="needed">
              {t.resaNeeded}
            </span>
          ) : visit.reservation === 'booked' ? (
            <span class="resa" data-resa="booked">
              {t.resaBooked(visit.reservationRef)}
            </span>
          ) : null}
        </span>
        <span class="more" aria-hidden="true">
          ›
        </span>
      </button>
      {/* The route to the visit's place, from where the person is, opened by the host on a map. */}
      {typeof visit.route === 'string' ? (
        <button
          type="button"
          class="route"
          data-route={visit.id}
          title={t.routeTo(where)}
          aria-label={t.routeTo(where)}
          onClick={() => void host.open(visit.route!)}
        >
          <IconSvg path={ROUTE_ICON} />
          <span aria-hidden="true">{t.route}</span>
        </button>
      ) : null}
    </li>
  );
}
