import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { DeckCard } from '@web/components/molecules/DeckCard';
import { chosenTime, windowOf } from '@web/components/molecules/TimeChoice';
import { httpLink, longDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { isKind, located, type Stage, type Trip } from '@web/lib/trip';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useAlert } from '@web/stores/alert';
import { useTrip, type Deck } from '@web/stores/trip';

// The chevron that closes the visit guide's player: one sign for « refermer » on both.
const CLOSE_ICON = 'M6 6l12 12M18 6 6 18';
const PASS_ICON = 'M6 6l12 12M18 6 6 18';
const KEEP_ICON =
  'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.2 1.7-2 3.2-3.2 5.3-3.2 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z';

/**
 * What to do around a stage, one card at a time (ADR 189): a card kept (swiped right, the → key or the button) becomes a visit —
 * a visit proposed is kept (POST /trips/{id}/suggestions/{sid}/keep), anything else is added (POST /trips/{id}/visits); passed
 * (left), a visit proposed is passed for the whole group (…/pass), an event or a place for the person alone, on this stage
 * (POST /trips/{id}/stages/{stageId}/proposals/{pid}/pass, the storm fresh-proposals): it is not proposed to them again.
 */
export function TripDeck({ trip, stage }: { trip: Trip; stage: Stage }) {
  const T = words();
  const deck = useTrip(state => (state.deck && state.deck.stageId === stage.id ? state.deck : null));
  const box = useTrip(state => state.boxes[stage.id]);
  const root = useRef<HTMLDivElement>(null);

  async function decide(keep: boolean) {
    const { deck: current, command, auth, patchDeck, closeDeck } = useTrip.getState();
    if (!current || current.busy || current.stageId !== stage.id) return;
    const { show, hide } = useAlert.getState();
    const card = current.cards[current.at];
    const element = root.current?.querySelector<HTMLElement>('.deck-card') ?? null;
    const chosen = element?.querySelector<HTMLInputElement>('.deck-days input:checked');
    const onDay = chosen ? chosen.value : card.day;
    const atTime = chosenTime(element, card);
    const base = `/trips/${encodeURIComponent(trip.id)}`;
    patchDeck(current.serial, { busy: true });
    let done: unknown = true;
    try {
      if (card.suggestion) {
        const path = `${base}/suggestions/${encodeURIComponent(card.suggestion.id)}/${keep ? 'keep' : 'pass'}`;
        done = await command!(path, keep ? { body: { day: onDay }, auth } : { auth });
      } else if (keep) {
        const visit = {
          title: card.title.slice(0, 120),
          kind: isKind(card.kind) ? card.kind : 'activity',
          day: onDay,
          time: atTime,
          place: card.place && located(card.place) ? card.place : null,
          note: card.summary ? card.summary.slice(0, 2000) : null,
          url: httpLink(card.url),
          window: windowOf(card),
          // The card it is kept from (ADR 242): the guides other travellers shared of it are offered to the visit.
          sourceId: card.id.slice(0, 200),
        };
        done = await command!(`${base}/visits`, { body: { visits: [visit] }, auth });
      } else {
        const path = `${base}/stages/${encodeURIComponent(stage.id)}/proposals/${encodeURIComponent(card.id)}/pass`;
        done = await command!(path, { auth });
      }
    } catch {
      done = null;
      show('error', T.network);
    }
    if (!done) {
      patchDeck(current.serial, { busy: false });
      if (element) {
        element.style.transform = '';
        element.dataset.lean = '';
      }
      return;
    }
    const kept = current.kept + (keep ? 1 : 0);
    const passed = current.passed || (!keep && !!card.suggestion);
    patchDeck(current.serial, { kept, passed });
    if (keep) show('ok', T.eventKept.replace('{title}', card.title).replace('{day}', longDay(String(onDay), T.locale)));
    else hide();
    if (element) {
      element.style.transform = '';
      element.classList.add(keep ? 'gone-keep' : 'gone-pass');
      await new Promise(resolve =>
        setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220),
      );
    }
    if (useTrip.getState().deck?.serial !== current.serial) return;
    const at = current.at + 1;
    patchDeck(current.serial, { busy: false, at });
    // Every card seen: what was kept goes to the plan, shown on its day.
    if (at >= current.cards.length && kept) return void closeDeck(true);
    root.current?.querySelector<HTMLElement>('.deck')?.focus({ preventScroll: true });
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!deck || !(e.target instanceof Element)) return;
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      void decide(e.key === 'ArrowRight');
    }
  };

  // The cards read, the deck itself has the focus: ← and → decide at once.
  useEffect(() => {
    if (deck) root.current?.querySelector<HTMLElement>('.deck')?.focus({ preventScroll: true });
  }, [deck?.serial]);

  return (
    <div class="trip-deck" data-deck={stage.id} hidden={!deck && !box} ref={root} onKeyDown={onKeyDown}>
      {deck ? (
        <DeckView deck={deck} stage={stage} decide={decide} />
      ) : box ? (
        <>
          <div class="deck-head">
            <h3 id="deck-title">{stage.place.name}</h3>
            <CloseDeck />
          </div>
          {box.kind === 'loading' ? (
            <div class="deck deck-loading" aria-busy="true">
              <div class="deck-skeleton" aria-hidden="true">
                <div class="deck-skeleton-hero" />
                <div class="deck-skeleton-body">
                  <span />
                  <span />
                  <span />
                </div>
              </div>
              <p class="deck-loading-text" role="status">
                {box.text}
              </p>
            </div>
          ) : (
            <p class="alert error">{box.text}</p>
          )}
        </>
      ) : null}
    </div>
  );
}

/**
 * The deck's window closed (what was kept goes to the plan): a round « × » at the top right, over the card, which stays there as
 * the card scrolls (the owner, 31 December 2026); the deck's title is said to a screen reader, not shown.
 */
export const DONE_ICON = 'M20 6 9 17l-5-5';
export const NO_EVENT_ICON =
  'M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4M10 13.5l4 4M14 13.5l-4 4';
export const NO_SIGHT_ICON = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z';

function CloseDeck() {
  const T = words();
  return (
    <button
      type="button"
      class="deck-back"
      data-action="deck-close"
      aria-label={T.close}
      onClick={() => {
        useAlert.getState().hide();
        useTrip.getState().dismissDeck();
      }}
    >
      <IconSvg path={CLOSE_ICON} />
    </button>
  );
}

/**
 * The deck in a window of its own, over the page (a modal dialog): the whole screen on a phone, in the middle on a wider one, so
 * that its card, its day and its time, and its two buttons are seen at once. Escape, the backdrop or « Fermer » closes it.
 */
export function TripDeckDialog({ trip }: { trip: Trip }) {
  const stageId = useTrip(state => state.deck?.stageId ?? Object.keys(state.boxes)[0] ?? null);
  const stage = trip.stages.find(s => s.id === stageId) ?? null;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (stage && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
    }
    if (!stage && box.open) {
      if (box.close) box.close();
      else box.removeAttribute('open');
    }
  }, [!!stage]);
  return (
    <dialog
      ref={dialog}
      class="trip-deck-sheet"
      aria-labelledby="deck-title"
      onCancel={e => {
        e.preventDefault();
        useTrip.getState().dismissDeck();
      }}
      onClick={e => e.target === dialog.current && useTrip.getState().dismissDeck()}
    >
      {stage && <TripDeck trip={trip} stage={stage} />}
    </dialog>
  );
}

function DeckView({ deck, stage, decide }: { deck: Deck; stage: Stage; decide: (keep: boolean) => Promise<void> }) {
  const T = words();
  // How to use the deck and where its cards come from, said only when asked (the « i » under the count).
  const [how, setHow] = useState(false);
  const { pack, cards, at, kept, source, failure } = deck;
  const place = stage.place.name;
  const credit = source ? (
    <p class="hint deck-credit">
      <a href={httpLink(source.url) || '#'} rel="noopener noreferrer" target="_blank">
        {(pack === 'events' ? T.credit : T.creditSights)
          .replace('{name}', source.name)
          .replace('{licence}', source.licence)}
      </a>
    </p>
  ) : (
    <p class="hint">{failure || ''}</p>
  );
  const head = (
    <div class="deck-head">
      <h3 id="deck-title">{(pack === 'events' ? T.deckTitle : T.sightsTitle).replace('{place}', place)}</h3>
      <CloseDeck />
    </div>
  );
  if (at >= cards.length) {
    if (kept) return null;
    return (
      <>
        {head}
        {/* Nothing (more) to show: said plainly in the middle, with the way on — the other kind of cards, or back. */}
        <div class="deck-empty">
          <span class="deck-empty-icon" aria-hidden="true">
            <IconSvg path={cards.length ? DONE_ICON : pack === 'events' ? NO_EVENT_ICON : NO_SIGHT_ICON} />
          </span>
          <p class="deck-empty-text" data-deck-end>
            {(cards.length ? T.deckEnd : pack === 'events' ? T.deckEmpty : T.sightsEmpty).replace('{place}', place)}{' '}
            {cards.length ? T.noneKept : ''}
          </p>
          <div class="deck-empty-actions">
            <button
              type="button"
              class="pill-btn primary"
              data-action="deck-other"
              onClick={() => {
                useAlert.getState().hide();
                void useTrip
                  .getState()
                  .openDeck(stage.id, pack === 'events' ? 'sights' : 'events', undefined, deck.asked);
              }}
            >
              {(pack === 'events' ? T.sightsAt : T.outingsAt).replace('{place}', place)}
            </button>
            {/* What was passed here seen again, then farther around the stage: as « Flâner là où vous êtes » offers (the owner). */}
            {!deck.asked.again && (
              <button
                type="button"
                class="pill-btn"
                data-action="deck-again"
                onClick={() => {
                  useAlert.getState().hide();
                  void useTrip.getState().openDeck(stage.id, pack, deck.only, { ...deck.asked, again: true });
                }}
              >
                {todayWords().wanderHere.again}
              </button>
            )}
            {!deck.asked.wider && (
              <button
                type="button"
                class="pill-btn"
                data-action="deck-wider"
                onClick={() => {
                  useAlert.getState().hide();
                  void useTrip.getState().openDeck(stage.id, pack, deck.only, { ...deck.asked, wider: true });
                }}
              >
                {todayWords().wanderHere.wider}
              </button>
            )}
            <button
              type="button"
              class="pill-btn"
              data-action="deck-done"
              onClick={() => {
                useAlert.getState().hide();
                useTrip.getState().dismissDeck();
              }}
            >
              {T.close}
            </button>
          </div>
        </div>
        {credit}
      </>
    );
  }
  const card = cards[at];
  const act = (keep: boolean) => () => {
    useAlert.getState().hide();
    void decide(keep);
  };
  return (
    <>
      {head}{' '}
      <div class="deck" tabIndex={0} role="group" aria-label={T.deckHint}>
        <DeckCard key={`${deck.serial}-${at}`} card={card} onDecide={keep => void decide(keep)} />{' '}
        {cards[at + 1] && (
          <DeckCard key={`${deck.serial}-${at + 1}-next`} card={cards[at + 1]} onDecide={() => undefined} behind />
        )}
      </div>{' '}
      <div class="deck-actions">
        <button
          type="button"
          class="deck-btn deck-pass"
          data-action="deck-pass"
          aria-label={T.passOf.replace('{title}', card.title)}
          onClick={act(false)}
        >
          <span class="deck-disc">
            <IconSvg path={PASS_ICON} />
          </span>
          {T.pass}
        </button>{' '}
        <span class="deck-mid">
          <span class="muted" data-deck-count>
            {T.deckCount.replace('{n}', String(at + 1)).replace('{total}', String(cards.length))}
          </span>
          <button
            type="button"
            class="deck-info"
            data-action="deck-how"
            aria-label={T.deckHow}
            aria-expanded={how ? 'true' : 'false'}
            aria-controls="deck-how"
            onClick={() => setHow(!how)}
          >
            i
          </button>
        </span>{' '}
        <button
          type="button"
          class="deck-btn deck-keep"
          data-action="deck-keep"
          aria-label={T.keepOf.replace('{title}', card.title)}
          onClick={act(true)}
        >
          <span class="deck-disc">
            <IconSvg path={KEEP_ICON} />
          </span>
          {T.keep}
        </button>
      </div>{' '}
      <div class="deck-how" id="deck-how" hidden={!how}>
        <p class="hint">{T.deckHint}</p>
        {source && credit}
      </div>
      {!source && credit}
    </>
  );
}
