import { useEffect, useRef, useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { TodayThing } from '@web/components/molecules/TodayThing';
import { TripDeckDialog } from '@web/components/organisms/TripDeck';
import { longDay, shortDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { daysOf, stayUrl } from '@web/lib/trip';
import {
  dayFor,
  focusStage,
  inOrder,
  linkIn,
  matches,
  type Stage,
  type Trip,
  type TripNow,
} from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useAlert } from '@web/stores/alert';
import { useTravellerToday, type Scope, type Thing } from '@web/stores/travellerToday';
import { useTrip } from '@web/stores/trip';

export const MAGNIFIER = 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM20 20l-4.2-4.2';

/** How many results a search shows. */
const RESULTS = 8;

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
 * One card at a time, for the stage the finder is on: a single « En cartes » before the scopes, drawn apart from them,, which opens the cards of the
 * scope chosen — the outings for « Sorties » and « Tout », the places to visit for the sights and the tables.
 */
function FinderCards({ trip, stage, scope }: { trip: Trip; stage: Stage; scope: Scope }) {
  const F = todayWords().finder;
  const pack = scope === 'sights' || scope === 'meals' ? 'sights' : 'events';
  return (
    <button
      type="button"
      class="tt-scope tt-card-btn"
      data-action="cards"
      data-pack={pack}
      aria-haspopup="dialog"
      onClick={() => void openCards(trip.id, stage.id, pack)}
    >
      <IconSvg path={CARDS_ICON} />
      {F.cards}
    </button>
  );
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

/** Two cards, one over the other. */
const CARDS_ICON = 'M8 4h10a2 2 0 0 1 2 2v12M6 7h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z';

/** The things of a scope: the outings, the places to see but the tables, the tables, or all. */
const inScope = (scope: Scope) => (thing: Thing) =>
  scope === 'events'
    ? thing.pack === 'events'
    : scope === 'sights'
      ? thing.pack === 'sights' && thing.kind !== 'meal'
      : scope === 'meals'
        ? thing.kind === 'meal'
        : true;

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
 * The one way to add to the trip, « Ajouter au voyage »: one field, for which stage, what to look for. What Akoste finds around
 * the stage — its outings, its places to see, its tables — each added on its day in one gesture (« + sam. 27 »); its places to
 * stay, on the search page at the stage's town and dates; and a link found elsewhere, pasted in the field or after « Coller un
 * lien », kept with the name, the day and the time given. At the top of the page on a computer (`inline`), in a sheet on a phone.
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
  const field = useRef<HTMLInputElement>(null);
  const set = useTravellerToday.getState().setFinder;
  useEffect(() => {
    if (stage) void useTravellerToday.getState().loadPack(stage.id);
  }, [stage?.id]);
  useEffect(() => {
    // On a computer, what opens the sheet elsewhere on the page brings the finder into view instead, its field focused.
    if (!inline || !sheet) return;
    useTravellerToday.getState().closeSheet();
    document.getElementById('add')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    if (finder.mode === 'search') field.current?.focus({ preventScroll: true });
  }, [inline, sheet]);
  const things = pack?.kind === 'read' ? pack.things : [];
  const shown = things.filter(inScope(finder.scope)).filter(t => matches(finder.query, t.title, t.summary));
  const meals = things.some(t => t.kind === 'meal');
  const query = finder.query.trim();
  const onInput = (value: string) => {
    const link = linkIn(value);
    // A link pasted in the field is a thing found elsewhere: the form to keep it opens, the link in it.
    if (link) set({ query: '', mode: 'write', scope: 'link', draft: { title: '', url: link }, said: null });
    else set({ query: value, said: null });
  };
  const submit = (e: Event) => {
    e.preventDefault();
    if (finder.scope === 'stays' || !query) return;
    if (!shown.length) set({ mode: 'write', draft: { title: query, url: '' }, said: null });
    else document.querySelector<HTMLElement>('#finder-results .tt-add')?.focus();
  };
  const pick = (scope: Scope) =>
    set({ scope, mode: scope === 'link' ? 'write' : 'search', said: null, draft: { title: '', url: '' } });
  return (
    <div class={`tt-finder${inline ? ' wide' : ''}`}>
      <form class="tt-finder-form" role="search" aria-label={F.title} onSubmit={submit}>
        <div class="tt-field">
          <label for="finder-q" class="sr-only">
            {F.field}
          </label>
          <span class="tt-field-icon">
            <IconSvg path={MAGNIFIER} />
          </span>
          <input
            ref={field}
            type="search"
            id="finder-q"
            autoComplete="off"
            enterKeyHint="search"
            placeholder={F.placeholder}
            value={finder.query}
            onInput={e => onInput(e.currentTarget.value)}
          />
        </div>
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
        <button type="submit" class="pill-btn primary tt-search">
          {F.search}
        </button>
      </form>
      <div class="tt-scopes" role="group" aria-label={F.scopesLabel}>
        {stage && finder.mode === 'search' && finder.scope !== 'stays' && (
          <FinderCards trip={trip} stage={stage} scope={finder.scope} />
        )}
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
      ) : (
        <div id="finder-results" aria-busy={pack?.kind === 'loading'}>
          {(!pack || pack.kind === 'loading') && <p class="muted">{F.loading(stage.place.name)}</p>}
          {pack?.kind === 'error' && <p class="muted">{pack.text}</p>}
          {pack?.kind === 'read' && shown.length === 0 && (
            <p class="muted">{query ? F.noMatch(query) : F.none(stage.place.name)}</p>
          )}
          {shown.length > 0 && (
            <ul class="tt-results">
              {shown.slice(0, inline && !query ? 3 : RESULTS).map(thing => (
                <TodayThing key={thing.id} thing={thing} stage={stage} trip={trip} today={now.today} variant="row" />
              ))}
            </ul>
          )}
          {query && shown.length === 0 && pack?.kind !== 'loading' && (
            <button
              type="button"
              class="pill-btn"
              data-action="write-it"
              onClick={() => set({ mode: 'write', draft: { title: query, url: '' }, said: null })}
            >
              {F.writeIt(query)}
            </button>
          )}
        </div>
      )}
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
