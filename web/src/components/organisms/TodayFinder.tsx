import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { TripDeckDialog } from '@web/components/organisms/TripDeck';
import { longDay, shortDay } from '@web/lib/agenda';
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
async function openCards(tripId: string, stageId: string, pack: 'events' | 'sights') {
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
  await useTrip.getState().openDeck(stageId, pack);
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

const SCOPES: Scope[] = ['all', 'events', 'sights', 'meals', 'stays', 'link'];

/**
 * The one way to add to the trip, « Ajouter au voyage »: for which stage, what to look for, then « Chercher », which opens what
 * Akoste finds around the stage one card at a time (its outings, or its places to visit for the sights and the tables), a card kept
 * a visit on its day; its places to stay, on the search page at the stage's town and dates; and a link found elsewhere, after
 * « Lien », kept with the name, the day and the time given. At the top of the page on a computer (`inline`), in a sheet on a phone.
 */
export function TodayFinder({ trip, now, inline }: { trip: Trip; now: TripNow; inline: boolean }) {
  const W = todayWords();
  const F = W.finder;
  const locale = words().locale;
  const finder = useTravellerToday(state => state.finder);
  const sheet = useTravellerToday(state => state.sheet);
  const stages = inOrder(trip);
  const stage = stages.find(s => s.id === finder.stageId) ?? focusStage(trip, now) ?? stages[0] ?? null;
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
  // « Chercher » opens what Akoste found around the stage one card at a time: the outings, or for the sights and the tables the
  // places to visit. A stay is searched on the search page.
  const deck = finder.scope === 'sights' || finder.scope === 'meals' ? 'sights' : 'events';
  const submit = (e: Event) => {
    e.preventDefault();
    if (finder.scope === 'stays' || !stage) return;
    void openCards(trip.id, stage.id, deck);
  };
  const pick = (scope: Scope) =>
    set({ scope, mode: scope === 'link' ? 'write' : 'search', said: null, draft: { title: '', url: '' } });
  return (
    <div class={`tt-finder${inline ? ' wide' : ''}`}>
      <form class="tt-finder-form" role="search" aria-label={F.title} onSubmit={submit}>
        {stages.length > 0 && (
          <div class="field tt-for">
            <label for="finder-stage">{F.for}</label>
            <select
              id="finder-stage"
              value={stage?.id}
              onChange={e => set({ stageId: e.currentTarget.value, said: null })}
            >
              {stages.map(s => (
                <option key={s.id} value={s.id}>
                  {s.place.name} · {shortDay(s.checkIn, locale)}
                </option>
              ))}
            </select>
          </div>
        )}
      </form>
      <div class="tt-scopes" role="group" aria-label={F.scopesLabel}>
        {SCOPES.filter(s => s !== 'meals' || meals).map(scope => (
          <button
            key={scope}
            type="button"
            class={`tt-scope${scope === 'link' ? ' link' : ''}`}
            data-scope={scope}
            aria-pressed={finder.scope === scope ? 'true' : 'false'}
            onClick={() => pick(scope)}
          >
            {F.scopes[scope]}
          </button>
        ))}
      </div>
      {stage && finder.mode === 'search' && finder.scope !== 'stays' && (
        <button type="button" class="pill-btn primary tt-search" onClick={submit}>
          {F.search}
        </button>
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
      ) : !stage ? null : finder.scope === 'stays' ? (
        <div class="tt-stays" id="finder-stays">
          <p>{F.stays(stage.place.name, shortDay(stage.checkIn, locale), shortDay(stage.checkOut, locale))}</p>
          <a class="pill-btn primary" href={stayUrl(stage)} data-nav-keep>
            {F.staysGo} →
          </a>
        </div>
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
        onClick={() => useTravellerToday.getState().openSheet()}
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
              <h2 id="finder-title">{W.finder.title}</h2>
              <button type="button" class="link-btn" data-action="close-sheet" onClick={close}>
                {W.finder.close}
              </button>
            </div>
            <TodayFinder trip={trip} now={now} inline={false} />
          </div>
        )}
      </dialog>
    </>
  );
}
