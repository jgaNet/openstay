import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripBookingLine } from '@web/components/molecules/TripBookingLine';
import { TripDeck } from '@web/components/organisms/TripDeck';
import { TripStayOptions } from '@web/components/organisms/TripStayOptions';
import { useBusy } from '@web/hooks/useBusy';
import { fill, S, words } from '@web/lib/akoste';
import { directions, located, plural, pointOf, type Stage, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { PACKS, useTrip } from '@web/stores/trip';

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
 * A stage of the trip: where, when, where it sleeps; then its gestures in the order a stage is prepared — homes to stay in, proposed
 * here (or the booking to detach), its packs of things to do, its route from the stage before, and its removal.
 */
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
  const stagePath = `${base}/stages/${encodeURIComponent(s.id)}`;
  return (
    <li class="trip-stage" data-stage={s.id}>
      <div>
        <strong>{s.place.name}</strong>{' '}
        <div class="muted">
          {fill(T.dates, { from: S().day(s.checkIn, T.locale), to: S().day(s.checkOut, T.locale) })} ·{' '}
          {plural(s.nights, T.nightsCount)}
        </div>{' '}
        <div>
          <TripBookingLine stage={s} />
        </div>
      </div>{' '}
      <span class="trip-stage-actions">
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
        ) : (
          <button
            type="button"
            class="pill-btn"
            data-action="stays"
            data-id={s.id}
            aria-expanded={staysOpen ? 'true' : 'false'}
            onClick={() => useTrip.getState().toggleStays(s.id)}
          >
            {staysOpen ? T.staysHide : T.findStay}
          </button>
        )}{' '}
        {PACKS.map(pack => {
          const waiting = waitingFor(s.id, pack).length;
          return located(s.place) || waiting ? (
            <BusyButton
              key={pack}
              class="link-btn"
              data-action="deck"
              data-pack={pack}
              data-id={s.id}
              ask={hide}
              work={() => useTrip.getState().openDeck(s.id, pack)}
            >
              {T[pack === 'events' ? 'outingsAt' : 'sightsAt'].replace('{place}', s.place.name) +
                (waiting ? ` · ${plural(waiting, T.waitingCount)}` : '')}
            </BusyButton>
          ) : null;
        })}{' '}
        <RouteLink
          href={directions(before ? pointOf(before.place) : null, pointOf(s.place) as string)}
          text={before ? T.routeFrom.replace('{place}', before.place.name) : T.route}
        />{' '}
        <BusyButton
          class="link-btn"
          data-action="remove-stage"
          data-id={s.id}
          aria-label={T.removeStage.replace('{place}', s.place.name)}
          ask={() => (hide(), confirm(T.confirmRemoveStage))}
          work={() => send(stagePath, { method: 'DELETE' }, T.stageRemoved)}
        >
          {T.remove}
        </BusyButton>
      </span>{' '}
      {!s.booking && !s.bookedElsewhere && <TripStayOptions trip={trip} stage={s} />} <TripDeck trip={trip} stage={s} />{' '}
      {s.booking && !s.booking.cancelled ? null : <ElsewhereForm trip={trip} stage={s} />}
    </li>
  );
}
