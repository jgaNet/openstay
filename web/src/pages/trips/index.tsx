import { useEffect, useState } from 'preact/hooks';

import { TripList } from '@web/components/organisms/TripList';
import { TripNewSheet, type TripDraft } from '@web/components/organisms/TripNewForm';
import { TripView } from '@web/components/organisms/TripView';
import { AccountColumn } from '@web/components/templates/AccountColumn';
import { useCommand } from '@web/hooks/useCommand';
import { lang, S, words } from '@web/lib/akoste';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

const COPY = {
  fr: {
    title: 'Préparer un voyage',
    lede: 'Vos voyages, partagés avec votre groupe : les étapes, les endroits à visiter et votre calendrier.',
    back: '← Tous mes voyages',
    form: {
      title: 'Nouveau voyage',
      name: 'Nom du voyage',
      from: 'Du',
      to: 'Au',
      submit: 'Créer le voyage',
      close: 'Fermer',
    },
    add: 'Nouveau voyage',
  },
  en: {
    title: 'Plan a trip',
    lede: 'Your trips, shared with your group: the stages, the places to visit and your calendar.',
    back: '← All my trips',
    form: { title: 'New trip', name: 'Trip name', from: 'From', to: 'To', submit: 'Create the trip', close: 'Close' },
    add: 'New trip',
  },
};

/** The trip said on the home page (`?name=…&from=…&to=…`), read once and taken off the address. */
function readDraft(): TripDraft | null {
  const q = new URLSearchParams(location.search);
  if (!q.has('name') && !q.has('from') && !q.has('to')) return null;
  const draft = { name: q.get('name') || '', from: q.get('from') || '', to: q.get('to') || '' };
  if (S().token.get()) {
    for (const k of ['name', 'from', 'to']) q.delete(k);
    history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
  }
  return draft;
}

/** Where « Aujourd'hui » sent the traveller in the trip (`?at=stage:<id>` or `?at=visit:<id>`), read once and taken off the address. */
function takeAt(): string | null {
  const q = new URLSearchParams(location.search);
  const at = q.get('at');
  if (!at) return null;
  q.delete('at');
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
  return at;
}

/**
 * The trip opened where the change is made: a stage on « Itinéraire », a visit on « Jour par jour », opened; scrolled to
 * and lit a moment, so the eye finds it.
 */
function focusAt(at: string) {
  const [kind, id] = [at.slice(0, at.indexOf(':')), at.slice(at.indexOf(':') + 1)];
  if (kind !== 'stage' && kind !== 'visit') return;
  useTrip.getState().setTab(kind === 'visit' ? 'days' : 'route');
  const selector =
    kind === 'visit' ? `.trip-visit[data-visit="${CSS.escape(id)}"]` : `.trip-stage[data-stage="${CSS.escape(id)}"]`;
  let tries = 0;
  const find = () => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return void (++tries < 40 && setTimeout(find, 50));
    if (kind === 'visit') {
      const fold = el.querySelector<HTMLDetailsElement>('details.trip-visit-fold');
      if (fold) fold.open = true;
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('trip-focus');
    setTimeout(() => el.classList.remove('trip-focus'), 2400);
  };
  requestAnimationFrame(find);
}

type View = { kind: 'none' } | { kind: 'list'; visit: number } | { kind: 'one'; id: string };

/** The token of the page: none before launch (said), none signed in (sent to sign in, and back here). */
function useAuth(): string | null {
  const [auth] = useState(() => (S().api ? S().token.get() : null));
  useEffect(() => {
    if (!S().api) useAlert.getState().show('notice', words().prelaunch);
    else if (!auth)
      location.href =
        '../login/' +
        (S().keep ? S().keep + '&' : '?') +
        'next=' +
        encodeURIComponent(location.pathname + location.search + location.hash);
  }, [auth]);
  return auth;
}

/**
 * My trips (the site's former trips.js, ADR 179): the trips the account keeps with its group (GET /trips/mine), a new one (POST /trips), and
 * one trip chosen by the hash (#<id>, GET /trips/{id}), day by day: its stages, with the booking each one has, and the places to
 * visit, added, changed or removed by any member; the group, the invitation link to share and the member's own calendar link.
 */
export default function TripsPage() {
  const copy = COPY[lang()];
  const T = words();
  const [draft] = useState(readDraft);
  const auth = useAuth();
  const command = useCommand();
  const [view, setView] = useState<View>({ kind: 'none' });
  const { one, trip, me } = useTrip();

  useEffect(() => {
    if (!auth) return;
    useTrip.getState().setup(auth, command);
    let visits = 0;
    const route = () => {
      useAlert.getState().hide();
      const id = decodeURIComponent(location.hash.slice(1));
      if (id) {
        setView({ kind: 'one', id });
        const at = takeAt();
        void useTrip
          .getState()
          .open(id)
          .then(() => at && focusAt(at));
      } else {
        document.title = T.titleList;
        setView({ kind: 'list', visit: ++visits });
      }
    };
    window.addEventListener('hashchange', route);
    route();
    return () => window.removeEventListener('hashchange', route);
  }, [auth, command]);

  return (
    <AccountColumn>
      <section id="list" hidden={view.kind === 'one'}>
        <h1>{copy.title}</h1> <p class="lede">{copy.lede}</p>{' '}
        {auth && view.kind === 'list' ? <TripList auth={auth} visit={view.visit} /> : <div id="list-body" />}{' '}
        <TripNewSheet auth={auth} copy={copy.form} draft={draft} add={copy.add} />
      </section>{' '}
      <section id="one" hidden={view.kind !== 'one'}>
        <a class="back" href="#">
          {copy.back}
        </a>{' '}
        <div id="one-body">
          {view.kind === 'one' && one?.kind === 'loading' && <p class="muted">{T.loading}</p>}
          {view.kind === 'one' && one?.kind === 'error' && <p class="alert error">{one.message}</p>}
          {view.kind === 'one' && one?.kind === 'read' && trip && <TripView trip={trip} me={me} />}
        </div>
      </section>
    </AccountColumn>
  );
}
