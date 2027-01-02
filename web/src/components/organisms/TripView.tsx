import { useEffect } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { TripDatePicks } from '@web/components/molecules/TripDatePicks';
import { TripAddSheet } from '@web/components/organisms/TripAddSheet';
import { TripDeckDialog } from '@web/components/organisms/TripDeck';
import { TripCalendarLink } from '@web/components/organisms/TripCalendarLink';
import { TripGroup } from '@web/components/organisms/TripGroup';
import { TripReview } from '@web/components/organisms/TripReview';
import { TripDaysTab, TripMapTab } from '@web/components/organisms/TripProgram';
import { TripRouteTab } from '@web/components/organisms/TripStages';
import { fill, words } from '@web/lib/akoste';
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
  // A date chosen in its calendar is sent at once: the trip starts or ends then, unless it refuses (StageOutsideTrip…).
  const changeDates = async (change: { from?: string; to?: string }) => {
    useAlert.getState().hide();
    const { command, auth, reread } = useTrip.getState();
    if (await command!(`/trips/${encodeURIComponent(trip.id)}`, { method: 'PATCH', body: change, auth }))
      await reread(T.datesChanged);
  };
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
        <span class="muted">
          <TripDatePicks
            trip={trip}
            locale={T.locale}
            labels={{ from: T.datesFrom, to: T.datesTo }}
            onPick={change => void changeDates(change)}
          />{' '}
          · {plural(nights, T.nightsCount)}
        </span>{' '}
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
        <TripReview trip={trip} me={me} />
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
