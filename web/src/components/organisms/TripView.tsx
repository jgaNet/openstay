import { useEffect, useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { Button } from '@web/components/atoms/Button';
import { TripAddSheet } from '@web/components/organisms/TripAddSheet';
import { TripDeckDialog } from '@web/components/organisms/TripDeck';
import { TripCalendarLink } from '@web/components/organisms/TripCalendarLink';
import { TripGroup } from '@web/components/organisms/TripGroup';
import { TripDaysTab, TripMapTab } from '@web/components/organisms/TripProgram';
import { TripRouteTab } from '@web/components/organisms/TripStages';
import { shortDay } from '@web/lib/agenda';
import { fill, words } from '@web/lib/akoste';
import { useBusy } from '@web/hooks/useBusy';
import { daysOf, plural, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip, type TripTab } from '@web/stores/trip';

/** The end of a trip: the organiser deletes it for the whole group, a member leaves it. */
function TripEnd({ trip, owner }: { trip: Trip; owner: boolean }) {
  const T = words();
  const base = `/trips/${encodeURIComponent(trip.id)}`;
  const end = (path: string, method: string) => async () => {
    const { command, auth } = useTrip.getState();
    if (await command!(path, { method, auth })) location.hash = '';
  };
  const ask = (question: string) => () => (useAlert.getState().hide(), confirm(question));
  return (
    <p class="trip-end">
      {owner ? (
        <BusyButton class="pill-btn danger" data-action="delete" ask={ask(T.confirmDelete)} work={end(base, 'DELETE')}>
          {T.deleteTrip}
        </BusyButton>
      ) : (
        <BusyButton class="pill-btn" data-action="leave" ask={ask(T.confirmLeave)} work={end(base + '/leave', 'POST')}>
          {T.leaveTrip}
        </BusyButton>
      )}
    </p>
  );
}

/** The days the trip's stages and visits take, which its dates must keep: null when it has neither. */
function heldDays(trip: Trip): { from: string; to: string } | null {
  const days = [
    ...trip.stages.flatMap(stage => [stage.checkIn, stage.checkOut]),
    ...trip.visits.map(visit => visit.day).filter(Boolean),
  ].sort();
  return days.length ? { from: days[0], to: days[days.length - 1] } : null;
}

/**
 * The trip's dates, changed in place: an earlier or later start, an earlier or later end (PATCH /trips/{id}). The fields keep
 * the days its stages and visits take; the trip refuses any other (StageOutsideTrip, VisitOutsideTrip, TripTooLong).
 */
function TripDatesForm({ trip, onDone }: { trip: Trip; onDone: () => void }) {
  const T = words();
  const held = heldDays(trip);
  // The fields keep what is typed (a French field writes the day in figures as it comes): their days are read from them.
  const [{ from, to }, setDays] = useState({ from: trip.from, to: trip.to });
  const read = () => {
    const field = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
    setDays({ from: field('trip-dates-from'), to: field('trip-dates-to') });
  };
  const [busy, run] = useBusy();
  const nights = from && to && to >= from ? daysOf(from, to).length - 1 : null;
  useEffect(() => {
    document.getElementById('trip-dates-from')?.focus();
  }, []);
  const save = (e: Event) => {
    e.preventDefault();
    useAlert.getState().hide();
    if (!from || !to) return void document.getElementById(from ? 'trip-dates-to' : 'trip-dates-from')?.focus();
    if (from === trip.from && to === trip.to) return onDone();
    void run(async () => {
      const { command, auth, reread } = useTrip.getState();
      const path = `/trips/${encodeURIComponent(trip.id)}`;
      if (await command!(path, { method: 'PATCH', body: { from, to }, auth })) {
        onDone();
        await reread(T.datesChanged);
      }
    });
  };
  return (
    <form class="trip-dates-form" data-form="trip-dates" noValidate onSubmit={save}>
      <div class="trip-row">
        <div class="field">
          <label for="trip-dates-from">{T.datesFrom}</label>
          <input
            type="date"
            id="trip-dates-from"
            name="from"
            defaultValue={trip.from}
            max={held?.from}
            required
            onInput={read}
            onChange={read}
          />
        </div>{' '}
        <div class="field">
          <label for="trip-dates-to">{T.datesTo}</label>
          <input
            type="date"
            id="trip-dates-to"
            name="to"
            defaultValue={trip.to}
            min={held?.to ?? (from || undefined)}
            required
            onInput={read}
            onChange={read}
          />
        </div>
      </div>{' '}
      <p class="hint" aria-live="polite">
        {nights !== null && plural(nights, T.nightsCount)}
        {held && (
          <>
            {nights !== null && ' · '}
            {fill(T.datesHeld, { from: shortDay(held.from, T.locale, false), to: shortDay(held.to, T.locale, false) })}
          </>
        )}
      </p>{' '}
      <div class="trip-dates-actions">
        <Button class="pill-btn primary" type="submit" busy={busy} data-action="save-dates">
          {T.datesSave}
        </Button>{' '}
        <button type="button" class="link-btn" data-action="cancel-dates" onClick={onDone}>
          {T.datesCancel}
        </button>
      </div>
    </form>
  );
}

/** The first letter of a member's name, for their face in the trip's header. */
const initial = (name: string | null) => (name || '?').trim().charAt(0).toUpperCase() || '?';

/**
 * The trip's header: its name, its dates, the faces of its group; the faces open the group and the settings under it (the
 * members, the invitation link, the member's calendar, the trip's end), and the « + » opens them at the invitation link.
 */
function TripHeader({ trip, me }: { trip: Trip; me: string | null }) {
  const T = words();
  const open = useTrip(state => state.groupOpen);
  const invite = useTrip(state => state.inviteAsked);
  const nights = Math.max(0, daysOf(trip.from, trip.to).length - 1);
  // The trip's dates touched on « Mon voyage » (?dates=edit): the page opens on them, and the address forgets it.
  const [editing, setEditing] = useState(() => new URLSearchParams(location.search).get('dates') === 'edit');
  useEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has('dates')) return;
    url.searchParams.delete('dates');
    history.replaceState(history.state, '', url.href);
  }, []);
  useEffect(() => {
    // The invitation link asked for (the « + », the progress's last gesture): focused once its panel is shown.
    if (!open || !invite) return;
    useTrip.setState({ inviteAsked: false });
    document.getElementById('invitation')?.focus();
  }, [open, invite]);
  const toggle = (asked: boolean) => {
    useAlert.getState().hide();
    useTrip.setState({ groupOpen: asked || !open, inviteAsked: asked });
  };
  return (
    <header class="trip-head">
      <h1>{trip.name}</h1>{' '}
      <div class="trip-meta">
        <button
          type="button"
          class="trip-dates muted"
          data-action="edit-dates"
          aria-expanded={editing ? 'true' : 'false'}
          title={T.editDates}
          onClick={() => (useAlert.getState().hide(), setEditing(!editing))}
        >
          {shortDay(trip.from, T.locale, false)} → {shortDay(trip.to, T.locale, false)} ·{' '}
          {plural(nights, T.nightsCount)}
          <span class="sr-only"> · {T.editDates}</span>
          <svg class="trip-dates-pen" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path
              d="M4 20h4L19 9l-4-4L4 16v4z"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linejoin="round"
            />
          </svg>
        </button>{' '}
        <button
          type="button"
          class="trip-faces"
          data-action="group"
          aria-expanded={open ? 'true' : 'false'}
          aria-controls="trip-group"
          onClick={() => toggle(false)}
        >
          <span class="sr-only">
            {fill(T.groupOf, { names: trip.members.map(m => m.name || T.someone).join(', ') })}
          </span>
          {trip.members.slice(0, 4).map(m => (
            <span key={m.accountId} class="trip-face" aria-hidden="true">
              {initial(m.name)}
            </span>
          ))}
          {trip.members.length > 4 && (
            <span class="trip-face more" aria-hidden="true">
              +{trip.members.length - 4}
            </span>
          )}
        </button>
        <button
          type="button"
          class="trip-face invite"
          data-action="invite"
          aria-label={T.inviteGroup}
          onClick={() => toggle(true)}
        >
          +
        </button>
      </div>
      {editing && <TripDatesForm trip={trip} onDone={() => setEditing(false)} />}
      <div id="trip-group" class="trip-group-panel" hidden={!open}>
        <TripGroup trip={trip} me={me} /> <TripCalendarLink trip={trip} />{' '}
        <TripEnd trip={trip} owner={trip.ownerId === me} />
      </div>
    </header>
  );
}

const TABS: TripTab[] = ['route', 'days', 'map'];

/** The three parts of a trip, one shown at a time: its stages, its days, its map; ← → move between them, as tabs do. */
function TripTabs() {
  const T = words();
  const tab = useTrip(state => state.tab);
  const go = (next: TripTab) => {
    useAlert.getState().hide();
    useTrip.getState().setTab(next);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = TABS.indexOf(tab);
    const next = e.key === 'ArrowRight' ? TABS[(at + 1) % 3] : e.key === 'ArrowLeft' ? TABS[(at + 2) % 3] : null;
    if (!next) return;
    e.preventDefault();
    go(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div class="trip-tabs" role="tablist" aria-label={T.tabsLabel} onKeyDown={onKeyDown}>
      {TABS.map(each => (
        <button
          key={each}
          type="button"
          role="tab"
          id={`tab-${each}`}
          aria-selected={tab === each ? 'true' : 'false'}
          aria-controls={`panel-${each}`}
          tabIndex={tab === each ? 0 : -1}
          data-tab={each}
          onClick={() => go(each)}
        >
          {T.tabs[each]}
        </button>
      ))}
    </div>
  );
}

/**
 * One trip (#<id>), short to read on a phone: its header with its group, then one of its three parts — its stages, each with
 * where it sleeps and what is done there; its days, one line a visit; its map, day by day — and one way to add anything, the
 * « + Ajouter » that stays at hand.
 */
export function TripView({ trip, me }: { trip: Trip; me: string | null }) {
  const T = words();
  const tab = useTrip(state => state.tab);
  useEffect(() => {
    // A trip just made opens on its first stage to say.
    if (useTrip.getState().fresh !== trip.id) return;
    useTrip.setState({ fresh: null });
    if (!trip.stages.length) document.getElementById('stage-place')?.focus();
  }, [trip.id]);
  return (
    <div class="trip-page">
      <TripHeader trip={trip} me={me} /> <TripTabs />{' '}
      <section id="panel-route" role="tabpanel" aria-labelledby="tab-route" hidden={tab !== 'route'}>
        <TripRouteTab trip={trip} />
      </section>{' '}
      <section id="panel-days" role="tabpanel" aria-labelledby="tab-days" hidden={tab !== 'days'}>
        <TripDaysTab trip={trip} />
      </section>{' '}
      <section id="panel-map" role="tabpanel" aria-labelledby="tab-map" hidden={tab !== 'map'}>
        {tab === 'map' && <TripMapTab trip={trip} />}
      </section>{' '}
      <button
        type="button"
        class="trip-fab trip-fab-plus"
        data-action="add"
        aria-haspopup="dialog"
        aria-label={T.add}
        title={T.add}
        onClick={() => {
          useAlert.getState().hide();
          useTrip.getState().openSheet({ day: null, stageId: null, mode: trip.stages.length ? 'menu' : 'stage' });
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>{' '}
      <TripAddSheet trip={trip} /> <TripDeckDialog trip={trip} />
    </div>
  );
}
