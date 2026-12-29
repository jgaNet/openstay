import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { StageGuide } from '@web/components/molecules/StageGuide';
import { TripBookingLine } from '@web/components/molecules/TripBookingLine';
import { TripStayOptions } from '@web/components/organisms/TripStayOptions';
import { useBusy } from '@web/hooks/useBusy';
import { shortDay } from '@web/lib/agenda';
import { fill, words } from '@web/lib/akoste';
import { directions, endsOf, housed, located, plural, pointOf, visitsAt, type Stage, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { PACKS, useTrip } from '@web/stores/trip';

/** A house (the logo's), for where a stage sleeps; a sparkle, for what is done there. */
const HOUSE = 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6';
const SPARKLE = 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6';

/** The nights of a stage booked outside Akoste: what the members know of it, each part optional. */
function ElsewhereForm({ trip, stage: s }: { trip: Trip; stage: Stage }) {
  const T = words();
  const [busy, run] = useBusy();
  const submit = (e: Event) => {
    e.preventDefault();
    useAlert.getState().hide();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const part = (name: string) => String(f.get(name) || '').trim() || null;
    const body = { bookedElsewhere: { name: part('name'), address: part('address'), reference: part('reference') } };
    const path = `/trips/${encodeURIComponent(trip.id)}/stages/${encodeURIComponent(s.id)}`;
    void run(async () => {
      const { command, auth, reread } = useTrip.getState();
      if (await command!(path, { method: 'PATCH', body, auth })) await reread(T.elsewhereSaved);
    });
  };
  const field = (name: 'name' | 'address' | 'reference', label: string) => (
    <div class="field">
      <label for={`away-${name}-${s.id}`}>{label}</label>
      <input
        type="text"
        id={`away-${name}-${s.id}`}
        name={name}
        maxLength={200}
        defaultValue={s.bookedElsewhere?.[name] || ''}
      />
    </div>
  );
  return (
    <details class="trip-elsewhere">
      <summary>{s.bookedElsewhere ? T.elsewhereChange : T.elsewhereAsk}</summary>{' '}
      <form class="trip-form" data-elsewhere-form={s.id} onSubmit={submit}>
        <p class="hint">{T.elsewhereHint}</p> {field('name', T.elsewhereName)} {field('address', T.elsewhereAddress)}{' '}
        {field('reference', T.elsewhereReference)}{' '}
        <Button type="submit" class="pill-btn" busy={busy}>
          {T.elsewhereSend}
        </Button>
      </form>
    </details>
  );
}

/**
 * A stage of the trip, on the trip's thread: where and when; where it sleeps, with the homes proposed when it sleeps nowhere
 * yet; what is done there, with the one button that adds to it. Its rarer gestures —
 * the booking detached, the nights booked elsewhere, its route, its removal — wait under « ⋯ ».
 */
/** A pencil, to change; a plus, to add. */
const PENCIL = 'M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z';
const PLUS = 'M12 5v14M5 12h14';

export function TripStageItem({ trip, stage: s, index: i }: { trip: Trip; stage: Stage; index: number }) {
  const T = words();
  const waitingFor = useTrip(state => state.waitingFor);
  const staysOpen = useTrip(state => !!state.staysOpen[s.id]);
  const base = `/trips/${encodeURIComponent(trip.id)}`;
  const hide = () => useAlert.getState().hide();
  const send = async (path: string, options: Record<string, unknown>, message: string | null) => {
    const { command, auth, reread } = useTrip.getState();
    if (await command!(path, { ...options, auth })) await reread(message);
  };
  const before = i > 0 ? trip.stages[i - 1] : null;
  // The first stage is reached from where the one reading sets out, when they said it (the storm journey-ends).
  const setOut = useTrip(state => (i === 0 ? endsOf(trip, state.me, state.home ?? null).startPlace : null));
  const stagePath = `${base}/stages/${encodeURIComponent(s.id)}`;
  const sleeps = housed(s);
  const visits = visitsAt(trip, s);
  const waiting = PACKS.reduce((n, pack) => n + waitingFor(s.id, pack).length, 0);
  const guests = Math.max(1, trip.members.length);
  // « Jour par jour », at the first day the stage's visits fall on, where each can be moved, booked or removed.
  const openDays = () => {
    useAlert.getState().hide();
    useTrip.getState().setTab('days');
    const day = visits.map(v => v.day).sort()[0];
    requestAnimationFrame(() =>
      document.querySelector(`.trip-day[data-day="${day}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
    );
  };
  const add = () => {
    hide();
    useTrip.getState().openSheet({ day: null, stageId: s.id, mode: 'menu' });
  };
  return (
    <li class="trip-stage" data-stage={s.id}>
      <div class="trip-stage-head">
        <strong>{s.place.name}</strong>{' '}
        <span class="muted">
          {shortDay(s.checkIn, T.locale)} → {shortDay(s.checkOut, T.locale)} · {plural(s.nights, T.nightsCount)}
        </span>
      </div>{' '}
      <StageGuide place={s.place.name} guide={s.guide} />{' '}
      <div class={`trip-line ${sleeps ? 'done' : 'todo'}`} data-line="stay">
        <span class="trip-line-icon" aria-hidden="true">
          <IconSvg path={HOUSE} />
        </span>
        <span class="trip-line-text">
          {sleeps ? (
            <TripBookingLine stage={s} />
          ) : (
            <>
              <b>{T.whereToSleep}</b>
              <span class="muted">
                {fill(T.staysFor, { guests: plural(guests, T.guestsCount), nights: plural(s.nights, T.nightsCount) })}
              </span>
            </>
          )}
        </span>
        {!sleeps && (
          <button
            type="button"
            class="trip-line-btn"
            data-action="stays"
            data-id={s.id}
            aria-label={fill(staysOpen ? T.staysFoldAt : T.staysShowAt, { place: s.place.name })}
            aria-expanded={staysOpen ? 'true' : 'false'}
            onClick={() => useTrip.getState().toggleStays(s.id)}
          >
            {staysOpen ? T.staysFold : T.staysShow}
          </button>
        )}
      </div>{' '}
      {!s.booking && !s.bookedElsewhere && <TripStayOptions trip={trip} stage={s} />}{' '}
      <div class={`trip-line ${visits.length ? 'done' : 'todo'}`} data-line="visits">
        <span class="trip-line-icon" aria-hidden="true">
          <IconSvg path={SPARKLE} />
        </span>
        <span class="trip-line-text">
          <b>{visits.length ? plural(visits.length, T.visitsCount) : T.nothingPlanned}</b>
          <span class="muted">
            {visits.length
              ? visits
                  .slice(0, 3)
                  .map(v => v.title)
                  .join(' · ')
              : located(s.place)
                ? T.aroundPlace.replace('{place}', s.place.name)
                : T.writeYourOwn}
            {waiting ? ` · ${plural(waiting, T.waitingCount)}` : ''}
          </span>
        </span>
        {/* Kept visits are changed on their day: the pencil opens « Jour par jour » there; the + adds one. */}
        {visits.length ? (
          <span class="trip-line-actions">
            <button
              type="button"
              class="trip-line-round"
              data-action="edit-visits"
              aria-label={`${T.editVisits} · ${s.place.name}`}
              title={T.editVisits}
              onClick={openDays}
            >
              <IconSvg path={PENCIL} />
            </button>
            <button
              type="button"
              class="trip-line-round"
              data-action="add-to-stage"
              data-id={s.id}
              aria-haspopup="dialog"
              aria-label={T.addToPlace.replace('{place}', s.place.name)}
              title={T.add}
              onClick={add}
            >
              <IconSvg path={PLUS} />
            </button>
          </span>
        ) : (
          <button
            type="button"
            class="trip-line-btn fill"
            data-action="add-to-stage"
            data-id={s.id}
            aria-haspopup="dialog"
            onClick={add}
          >
            {T.discover}
            <span class="sr-only"> · {s.place.name}</span>
          </button>
        )}
      </div>{' '}
      <details class="trip-more">
        <summary aria-label={T.moreFor.replace('{place}', s.place.name)}>⋯</summary>
        <div class="trip-more-body">
          {s.booking ? (
            <BusyButton
              class="link-btn"
              data-action="detach"
              data-id={s.id}
              ask={hide}
              work={() => send(`${stagePath}/detach-booking`, {}, null)}
            >
              {T.detach}
            </BusyButton>
          ) : s.bookedElsewhere ? (
            <BusyButton
              class="link-btn"
              data-action="not-elsewhere"
              data-id={s.id}
              ask={hide}
              work={() => send(stagePath, { method: 'PATCH', body: { bookedElsewhere: null } }, T.elsewhereRemoved)}
            >
              {T.notElsewhere}
            </BusyButton>
          ) : null}{' '}
          <RouteLink
            href={directions(pointOf((before ?? { place: setOut }).place), pointOf(s.place) as string)}
            text={
              before
                ? T.routeFrom.replace('{place}', before.place.name)
                : setOut
                  ? T.routeFrom.replace('{place}', setOut.name)
                  : T.route
            }
          />{' '}
          <BusyButton
            class="link-btn danger"
            data-action="remove-stage"
            data-id={s.id}
            aria-label={T.removeStage.replace('{place}', s.place.name)}
            ask={() => (hide(), confirm(T.confirmRemoveStage))}
            work={() => send(stagePath, { method: 'DELETE' }, T.stageRemoved)}
          >
            {T.removeStageShort}
          </BusyButton>{' '}
          {s.booking && !s.booking.cancelled ? null : <ElsewhereForm trip={trip} stage={s} />}
        </div>
      </details>
    </li>
  );
}
