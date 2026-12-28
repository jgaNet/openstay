import { useEffect, useRef } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { Button } from '@web/components/atoms/Button';
import { LongText } from '@web/components/molecules/LongText';
import { MoveVisit } from '@web/components/molecules/MoveVisit';
import { useBusy } from '@web/hooks/useBusy';
import { httpLink } from '@web/lib/agenda';
import { lang, words } from '@web/lib/akoste';
import { directions, KIND_ICONS, kindOf, pointOf, type Visit } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/** The menu of a visit's less frequent actions, in the page's language. */
const COPY = {
  fr: { moreOf: 'Plus d’actions pour « {title} »' },
  en: { moreOf: 'More actions for “{title}”' },
};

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

/** Whether a visit needs booking, said once beside its place: to book, or booked (its reference is said on its own). */
function ReservationPill({ visit }: { visit: Visit }) {
  const T = words();
  if (visit.reservation === 'needed')
    return (
      <span class="pill warn" data-resa="needed" data-resa-badge>
        {T.resaNeeded}
      </span>
    );
  if (visit.reservation === 'booked')
    return (
      <span class="pill ok" data-resa="booked">
        {T.resaBooked}
      </span>
    );
  return null;
}

/** The button that says a visit still to book is booked, with its reference if the person gives one. */
function MarkBooked({ visit }: { visit: Visit }) {
  const T = words();
  const hide = useAlert(state => state.hide);
  const [busy, run] = useBusy();
  return (
    <Button
      class="trip-chip"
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
  );
}

/**
 * A place to visit on its day, one line: its time, its kind, its title, its place and whether it is booked; touched, its note,
 * then « C'est réservé » when it is to book, or else its route, and a « ⋯ » menu for the rest: its link, its move, its removal
 * (and its route, when « C'est réservé » takes the button's place).
 */
export function TripVisitItem({ visit, when }: { visit: Visit; when?: string }) {
  const T = words();
  const copy = COPY[lang()];
  const menu = useRef<HTMLDetailsElement>(null);
  // The menu closes on a touch beside it, and on Escape, as a menu does.
  useEffect(() => {
    const close = (e: Event) => {
      const box = menu.current;
      if (!box?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.contains(e.target as Node)) box.open = false;
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  const url = httpLink(visit.url);
  const kind = kindOf(visit);
  const point = pointOf(visit.place);
  const remove = async () => {
    useAlert.getState().hide();
    const { trip, command, auth, reread } = useTrip.getState();
    const path = `/trips/${encodeURIComponent(trip!.id)}/visits/${encodeURIComponent(visit.id)}`;
    if (await command!(path, { method: 'DELETE', auth })) await reread(T.visitRemoved);
  };
  return (
    <li class={`trip-visit k-${kind}`} data-visit={visit.id} data-kind={kind} data-when={when}>
      <details class="trip-visit-fold">
        <summary>
          <span class={`trip-visit-time${visit.time ? '' : ' all-day'}`}>{visit.time || T.allDay}</span>{' '}
          <span class="trip-visit-kind" role="img" aria-label={T.kinds[kind]}>
            <IconSvg path={KIND_ICONS[kind]} />
          </span>{' '}
          <span class="trip-visit-text">
            <strong>{visit.title}</strong>
            <span class="trip-visit-sub">
              <span class="muted">
                {[visit.duration ? minutes(visit.duration) : null, visit.place?.name || T.kinds[kind]]
                  .filter(Boolean)
                  .join(' · ')}
              </span>{' '}
              <span class="trip-resa">
                <ReservationPill visit={visit} />
                {visit.reservation === 'booked' && visit.reservationRef && (
                  <>
                    {' '}
                    <span class="muted">{visit.reservationRef}</span>
                  </>
                )}
              </span>
            </span>
          </span>
        </summary>
        <div class="trip-visit-body">
          {visit.note && <LongText tag="div" text={visit.note} soft />}{' '}
          <div class="trip-visit-actions">
            {visit.reservation === 'needed' ? (
              <MarkBooked visit={visit} />
            ) : (
              point && (
                <RouteLink
                  class="trip-chip trip-route"
                  href={directions(null, point)}
                  text={T.route}
                  aria-label={T.routeTo.replace('{place}', visit.place!.name)}
                />
              )
            )}{' '}
            <details class="trip-visit-more" ref={menu}>
              <summary
                class="trip-chip"
                data-action="visit-more"
                aria-label={copy.moreOf.replace('{title}', visit.title)}
              >
                <span aria-hidden="true">⋯</span>
              </summary>
              <div class="trip-visit-menu">
                {point && visit.reservation === 'needed' && (
                  <RouteLink
                    class="trip-menu-item trip-route"
                    href={directions(null, point)}
                    text={T.route}
                    aria-label={T.routeTo.replace('{place}', visit.place!.name)}
                  />
                )}{' '}
                {url && (
                  <a class="trip-menu-item" href={url} rel="noopener noreferrer" target="_blank">
                    {T.openLink}
                  </a>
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
                    if (await command!(path, { method: 'PATCH', body: { day, time }, auth }))
                      await reread(T.visitMoved);
                  }}
                />{' '}
                <BusyButton
                  class="trip-menu-item danger"
                  data-action="remove-visit"
                  data-id={visit.id}
                  aria-label={T.removeVisit.replace('{title}', visit.title)}
                  work={remove}
                >
                  {T.remove}
                </BusyButton>
              </div>
            </details>
          </div>
        </div>
      </details>
    </li>
  );
}
