import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { TripDeckDialog } from '@web/components/organisms/TripDeck';
import { longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { daysOf, stayUrl } from '@web/lib/trip';
import { dayFor, focusStage, inOrder, linkIn, type Stage, type Trip, type TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useAlert } from '@web/stores/alert';
import { useTravellerToday, type Scope } from '@web/stores/travellerToday';
import { useTrip } from '@web/stores/trip';

export const MAGNIFIER = 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM20 20l-4.2-4.2';

/** How many results a search shows. */

/**
 * The cards of the trip page (ADR 189), here: the trip read as the trips page reads it (GET /trips/{id}, its proposals with it),
 * the sheet closed, the deck of a stage's outings or places to visit opened in its own window. Kept, a card becomes a visit.
 */
async function openCards(tripId: string, stageId: string, pack: 'events' | 'sights', only?: 'meals' | 'noMeals') {
  const { auth, command, closeSheet } = useTravellerToday.getState();
  if (!auth || !command) return;
  const trips = useTrip.getState();
  trips.setup(auth, command);
  if (trips.trip?.id !== tripId) await trips.open(tripId);
  if (useTrip.getState().trip?.id !== tripId) {
    useAlert.getState().show('error', words().network);
    return;
  }
  closeSheet();
  await useTrip.getState().openDeck(stageId, pack, only);
}

/**
 * The window of the cards on this page: the trip page's, over the trip it read; once something kept was saved and the trip read
 * again, this page reads its own again.
 */
export function TodayCardsDialog() {
  const trip = useTrip(state => state.trip);
  useEffect(
    () =>
      useTrip.subscribe((state, before) => {
        if (before.trip && state.trip && state.trip !== before.trip && state.trip.id === before.trip.id)
          void useTravellerToday.getState().reread();
      }),
    [],
  );
  return trip ? <TripDeckDialog trip={trip} /> : null;
}

/**
 * A thing of one's own added to the trip: a link found elsewhere (Google, another site), kept with the name, the day and the time the
 * traveller gives it — Akoste never opens that page — or only a name. POST /trips/{id}/visits, as a visit written by hand.
 */
function WriteForm({ trip, stage, today }: { trip: Trip; stage: Stage | null; today: string }) {
  const W = todayWords();
  const F = W.finder;
  const locale = words().locale;
  const finder = useTravellerToday(state => state.finder);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const days = daysOf(trip.from, trip.to);
  const day = stage ? dayFor({ day: null }, stage, today) : days[0];
  const link = finder.scope === 'link' || !!finder.draft.url;
  useEffect(() => {
    form.current?.querySelector<HTMLInputElement>(link && !finder.draft.url ? '#finder-url' : '#finder-name')?.focus();
  }, [finder.scope]);
  const submit = (e: Event) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const url = String(f.get('url') || '').trim();
    const visit = {
      title: String(f.get('title') || '').trim(),
      day: String(f.get('day') || day),
      time: String(f.get('time') || '') || null,
      url: url ? (linkIn(url) ?? url) : null,
    };
    setBusy(true);
    void useTravellerToday
      .getState()
      .write(visit)
      .then(done => {
        if (!done) return;
        useTravellerToday.getState().setFinder({
          mode: 'search',
          scope: 'all',
          query: '',
          draft: { title: '', url: '' },
          said: W.added,
        });
      })
      .finally(() => setBusy(false));
  };
  return (
    <form ref={form} class="tt-write" id="finder-write" aria-labelledby="write-title" onSubmit={submit}>
      <h3 id="write-title">{link ? F.linkTitle : F.writeTitle}</h3>
      <p class="muted">{link ? F.linkHint : F.writeHint}</p>
      <div class="field">
        <label for="finder-url">
          {F.url} <span class="muted">({F.optional})</span>
        </label>
        <input
          type="url"
          id="finder-url"
          name="url"
          inputMode="url"
          placeholder="https://"
          defaultValue={finder.draft.url}
          maxLength={2000}
        />
      </div>
      <div class="field">
        <label for="finder-name">{F.name}</label>
        <input type="text" id="finder-name" name="title" required maxLength={120} defaultValue={finder.draft.title} />
      </div>
      <div class="trip-row">
        <div class="field">
          <label for="finder-day">{F.day}</label>
          <select id="finder-day" name="day" defaultValue={day}>
            {days.map(d => (
              <option key={d} value={d}>
                {longDay(d, locale)}
              </option>
            ))}
          </select>
        </div>
        <div class="field">
          <label for="finder-time">
            {F.time} <span class="muted">({F.optional})</span>
          </label>
          <input type="time" id="finder-time" name="time" />
        </div>
      </div>
      <p class="tt-actions">
        <Button type="submit" class="pill-btn primary" busy={busy}>
          {F.send}
        </Button>{' '}
        <button
          type="button"
          class="link-btn"
          data-action="back"
          onClick={() =>
            useTravellerToday.getState().setFinder({ mode: 'search', scope: 'all', draft: { title: '', url: '' } })
          }
        >
          {F.back}
        </button>
      </p>
    </form>
  );
}

const TILES: (Scope | 'walk')[] = ['events', 'sights', 'meals', 'stays', 'walk', 'link'];

/** Each round button its icon: a star for the outings, a camera for the places to see, a fork and knife, a house, headphones for the walk, and a plus for a link of one's own. */
export const TILE_ICONS: Record<string, string> = {
  events: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
  sights: 'M4 8h3l2-2.5h6L17 8h3v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  meals: 'M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3M17 21V3c-2 1.5-3 4.5-3 8h3',
  stays: 'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-5h4v5',
  walk: 'M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H5a1 1 0 0 1-1-1Zm16 0h-3v5h2a1 1 0 0 0 1-1Z',
  link: 'M12 5v14M5 12h14',
};

/**
 * The one way to add to the trip, « Ajouter au voyage »: for which stage, what to look for, then « Chercher », which opens what
 * Akoste finds around the stage one card at a time (its outings, or its places to visit for the sights and the tables), a card kept
 * a visit on its day; its places to stay, on the search page at the stage's town and dates; and a link found elsewhere, after
 * « Lien », kept with the name, the day and the time given. At the top of the page on a computer (`inline`), in a sheet on a phone.
 */
/** The stage the finder adds to: the one asked for (a stage or a day ahead touched on the path), else the one under way or the next. */
export function finderStage(trip: Trip, now: TripNow, stageId: string | null | undefined) {
  const stages = inOrder(trip);
  return stages.find(s => s.id === stageId) ?? focusStage(trip, now) ?? stages[0] ?? null;
}

/** « Ajouter à … » names the stage things are added to, not the trip: the town is what the traveller is choosing for. */
export function useFinderTitle(trip: Trip, now: TripNow): string {
  const stageId = useTravellerToday(state => state.finder.stageId);
  return todayWords().finder.titleTo(finderStage(trip, now, stageId)?.place.name ?? trip.name);
}

export function TodayFinder({ trip, now, inline }: { trip: Trip; now: TripNow; inline: boolean }) {
  const W = todayWords();
  const F = W.finder;
  const finder = useTravellerToday(state => state.finder);
  const sheet = useTravellerToday(state => state.sheet);
  const stage = finderStage(trip, now, finder.stageId);
  const pack = useTravellerToday(state => (stage ? state.packs[stage.id] : undefined));
  const set = useTravellerToday.getState().setFinder;
  useEffect(() => {
    if (stage) void useTravellerToday.getState().loadPack(stage.id);
  }, [stage?.id]);
  useEffect(() => {
    // On a computer, what opens the sheet elsewhere on the page brings the finder into view instead.
    if (!inline || !sheet) return;
    useTravellerToday.getState().closeSheet();
    document.getElementById('add')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [inline, sheet]);
  const things = pack?.kind === 'read' ? pack.things : [];
  const meals = things.some(t => t.kind === 'meal');
  // Each round button acts at once: the outings, the places to see or the tables open one card at a time; the places to stay open
  // on the search page at the stage's town and dates; « Lien » keeps a link found elsewhere.
  const cards = (scope: Scope) => {
    if (!stage) return;
    set({ scope, mode: 'search', said: null, draft: { title: '', url: '' } });
    // « Restos » opens the tables only; « Visites », beside it, the places to see without them.
    void openCards(
      trip.id,
      stage.id,
      scope === 'events' ? 'events' : 'sights',
      scope === 'meals' ? 'meals' : scope === 'sights' && meals ? 'noMeals' : undefined,
    );
  };
  const link = () => set({ scope: 'link', mode: 'write', said: null, draft: { title: '', url: '' } });
  return (
    <div class={`tt-finder${inline ? ' wide' : ''}`}>
      {stage && (
        <ul class="tt-tiles" aria-label={F.scopesLabel} data-stage={stage.id}>
          {/* The walk (ADR 245) is for the town one is in: a stage of today, not one to come. */}
          {TILES.filter(
            s =>
              (s !== 'meals' || meals) && (s !== 'walk' || (stage.checkIn <= now.today && now.today <= stage.checkOut)),
          ).map(scope => (
            <li key={scope}>
              {scope === 'stays' || scope === 'walk' ? (
                <a
                  class="tt-tile"
                  data-scope={scope}
                  href={scope === 'stays' ? stayUrl(stage) : '../walk/'}
                  data-nav-keep={scope === 'stays' ? true : undefined}
                >
                  <span class="tt-tile-icon" aria-hidden="true">
                    <IconSvg path={TILE_ICONS[scope]} />
                  </span>
                  {F.tiles[scope]}
                </a>
              ) : (
                <button
                  type="button"
                  class="tt-tile"
                  data-scope={scope}
                  aria-pressed={scope === 'link' ? (finder.mode === 'write' ? 'true' : 'false') : undefined}
                  aria-haspopup={scope === 'link' ? undefined : 'dialog'}
                  aria-label={scope === 'link' ? F.tiles.link : undefined}
                  onClick={() => (scope === 'link' ? link() : cards(scope))}
                >
                  <span class="tt-tile-icon" aria-hidden="true">
                    <IconSvg path={TILE_ICONS[scope]} />
                  </span>
                  {scope !== 'link' && F.tiles[scope]}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p class="tt-said" role="status">
        {finder.said}
      </p>
      {finder.mode === 'write' ? (
        <WriteForm
          key={`${finder.scope}|${finder.draft.url}|${finder.draft.title}`}
          trip={trip}
          stage={stage}
          today={now.today}
        />
      ) : null}
    </div>
  );
}

/**
 * On a phone, « Ajouter au voyage » behind a round button with a magnifier, always at hand above the shortcuts, opening the finder
 * in a sheet over the page: Escape, the backdrop or « Fermer » closes it.
 */
export function TodayFinderSheet({ trip, now }: { trip: Trip; now: TripNow }) {
  const W = todayWords();
  const sheet = useTravellerToday(state => state.sheet);
  const title = useFinderTitle(trip, now);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (sheet && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
      // The sheet, not its field, takes the focus: on a phone a focused field opens the keyboard over what the sheet proposes.
      box.focus();
    }
    if (!sheet && box.open) {
      if (box.close) box.close();
      else box.removeAttribute('open');
    }
  }, [sheet]);
  const close = () => useTravellerToday.getState().closeSheet();
  return (
    <>
      <button
        type="button"
        class="tt-fab"
        data-action="open-finder"
        aria-haspopup="dialog"
        aria-label={W.finder.open}
        onClick={() => useTravellerToday.getState().openSheet({ stageId: null })}
      >
        <IconSvg path={MAGNIFIER} />
      </button>
      <dialog
        ref={dialog}
        class="trip-sheet tt-sheet"
        id="finder-sheet"
        tabIndex={-1}
        aria-labelledby="finder-title"
        onClose={() => useTravellerToday.getState().sheet && close()}
        onClick={e => e.target === dialog.current && close()}
      >
        {sheet && (
          <div class="trip-sheet-body">
            <div class="trip-sheet-head">
              <h2 id="finder-title">{title}</h2>
              <button
                type="button"
                class="tt-sheet-close"
                data-action="close-sheet"
                aria-label={W.finder.close}
                title={W.finder.close}
                onClick={close}
              >
                <IconSvg path="M6 6l12 12M18 6 6 18" />
              </button>
            </div>
            <TodayFinder trip={trip} now={now} inline={false} />
          </div>
        )}
      </dialog>
    </>
  );
}
