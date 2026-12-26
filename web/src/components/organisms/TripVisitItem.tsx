import { BusyButton } from '@web/components/atoms/BusyButton';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { Button } from '@web/components/atoms/Button';
import { LongText } from '@web/components/molecules/LongText';
import { MoveVisit } from '@web/components/molecules/MoveVisit';
import { useBusy } from '@web/hooks/useBusy';
import { httpLink } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { directions, KIND_ICONS, kindOf, pointOf, type Visit } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/** A duration in the page's words: « 45 min », « 1 h 30 ». */
const minutes = (m: number): string => {
  const T = words();
  return m >= 60
    ? T.hours
        .replace('{h}', String(Math.floor(m / 60)))
        .replace('{m}', m % 60 ? String(m % 60).padStart(2, '0') : '')
        .trim()
    : T.minutes.replace('{m}', String(m));
};

/** Whether a visit needs booking: still to book, with the button that says it is booked, or booked, with its reference. */
function ReservationLine({ visit }: { visit: Visit }) {
  const T = words();
  const hide = useAlert(state => state.hide);
  const [busy, run] = useBusy();
  if (visit.reservation === 'needed')
    return (
      <div class="trip-resa">
        <span class="pill warn" data-resa="needed">
          {T.resaNeeded}
        </span>{' '}
        <Button
          class="link-btn"
          data-action="visit-booked"
          data-id={visit.id}
          aria-label={T.markBookedOf.replace('{title}', visit.title)}
          busy={busy}
          onClick={() => {
            hide();
            // The reference is optional: an empty answer says booked without one; cancelling the question changes nothing.
            const reference = prompt(T.reservationRefAsk, '');
            if (reference === null) return;
            const { trip, command, auth, reread } = useTrip.getState();
            void run(async () => {
              const body = { reservation: 'booked', reservationRef: reference.trim() || null };
              const path = `/trips/${encodeURIComponent(trip!.id)}/visits/${encodeURIComponent(visit.id)}`;
              if (await command!(path, { method: 'PATCH', body, auth })) await reread(T.visitBooked);
            });
          }}
        >
          {T.markBooked}
        </Button>
      </div>
    );
  if (visit.reservation === 'booked')
    return (
      <div class="trip-resa">
        <span class="pill ok" data-resa="booked">
          {T.resaBooked}
        </span>
        {visit.reservationRef && (
          <>
            {' '}
            <span class="muted">{visit.reservationRef}</span>
          </>
        )}
      </div>
    );
  return null;
}

/** A place to visit on its day: its kind, its time, its place, its note, whether it is booked, its link and its route. */
export function TripVisitItem({ visit }: { visit: Visit }) {
  const T = words();
  const url = httpLink(visit.url);
  const kind = kindOf(visit);
  const when = [visit.time, visit.duration ? minutes(visit.duration) : null].filter(Boolean).join(' · ');
  const point = pointOf(visit.place);
  const remove = async () => {
    useAlert.getState().hide();
    const { trip, command, auth, reread } = useTrip.getState();
    const path = `/trips/${encodeURIComponent(trip!.id)}/visits/${encodeURIComponent(visit.id)}`;
    if (await command!(path, { method: 'DELETE', auth })) await reread(T.visitRemoved);
  };
  return (
    <li class={`trip-visit k-${kind}`} data-visit={visit.id} data-kind={kind}>
      <div class="trip-visit-main">
        <span class="trip-visit-kind" role="img" aria-label={T.kinds[kind]}>
          <IconSvg path={KIND_ICONS[kind]} />
        </span>{' '}
        <div class="trip-visit-text">
          <strong>{visit.title}</strong>
          {when && (
            <>
              {' '}
              <span class="muted">{when}</span>
            </>
          )}{' '}
          {visit.place && visit.place.name && <div class="muted">{visit.place.name}</div>}{' '}
          {visit.note && <LongText tag="div" text={visit.note} />} <ReservationLine visit={visit} />{' '}
          {url && (
            <div>
              <a href={url} rel="noopener noreferrer" target="_blank">
                {T.openLink}
              </a>
            </div>
          )}{' '}
          <MoveVisit
            title={visit.title}
            day={visit.day}
            time={visit.time}
            window={visit.window}
            from={useTrip.getState().trip?.from}
            to={useTrip.getState().trip?.to}
            locale={T.locale}
            onMove={async (day, time) => {
              useAlert.getState().hide();
              const { trip, command, auth, reread } = useTrip.getState();
              const path = `/trips/${encodeURIComponent(trip!.id)}/visits/${encodeURIComponent(visit.id)}`;
              if (await command!(path, { method: 'PATCH', body: { day, time }, auth })) await reread(T.visitMoved);
            }}
          />{' '}
          {point && (
            <div>
              <RouteLink
                href={directions(null, point)}
                text={T.route}
                aria-label={T.routeTo.replace('{place}', visit.place!.name)}
              />
            </div>
          )}
        </div>
      </div>{' '}
      <BusyButton
        class="link-btn"
        data-action="remove-visit"
        data-id={visit.id}
        aria-label={T.removeVisit.replace('{title}', visit.title)}
        work={remove}
      >
        {T.remove}
      </BusyButton>
    </li>
  );
}
