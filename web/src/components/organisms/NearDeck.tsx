import { useEffect, useRef, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { DeckCard } from '@web/components/molecules/DeckCard';
import { TILE_ICONS } from '@web/components/organisms/TodayFinder';
import { DONE_ICON, NO_EVENT_ICON, NO_SIGHT_ICON } from '@web/components/organisms/TripDeck';
import { Button } from '@web/components/atoms/Button';
import { chosenTime, windowOf } from '@web/components/molecules/TimeChoice';
import { useCommand } from '@web/hooks/useCommand';
import { httpLink, isAgendaKind, longDay, today } from '@web/lib/agenda';
import { areaAround } from '@web/lib/searchQuery';
import { S, words } from '@web/lib/akoste';
import { located } from '@web/lib/trip';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useAlert } from '@web/stores/alert';
import { forgetFound, pointNow, useNearDeck, type NearOnly, type NearPack } from '@web/stores/nearDeck';
import { useTravellerToday } from '@web/stores/travellerToday';

const CLOSE_ICON = 'M6 6l12 12M18 6 6 18';
const PASS_ICON = 'M6 6l12 12M18 6 6 18';
const KEEP_ICON =
  'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.2 1.7-2 3.2-3.2 5.3-3.2 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z';

/** The deck in a window of its own over the page: the whole screen on a phone. Escape, the backdrop or « × » closes it. */
export function NearDeckDialog() {
  const T = words();
  const W = todayWords().wanderHere;
  const deck = useNearDeck(state => state.deck);
  const command = useCommand();
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // How the cards work and where they come from, said only when asked (the « i » under the count), for the card's room.
  const [how, setHow] = useState(false);
  const shown = deck.kind !== 'closed';
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (shown && !box.open) {
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
    }
    if (!shown && box.open) {
      if (box.close) box.close();
      else box.removeAttribute('open');
    }
  }, [shown]);
  const close = () => {
    useAlert.getState().hide();
    useNearDeck.getState().close();
  };

  async function decide(keep: boolean) {
    const current = useNearDeck.getState().deck;
    if (current.kind !== 'read' || current.busy) return;
    const { show, hide } = useAlert.getState();
    const card = current.cards[current.at];
    const element = root.current?.querySelector<HTMLElement>('.deck-card') ?? null;
    const chosen = element?.querySelector<HTMLInputElement>('.deck-days input:checked');
    const day = chosen ? chosen.value : card.day;
    const auth = S().token.get();
    useNearDeck.getState().patch(current.serial, { busy: true });
    // Kept, it goes to the traveller's own calendar (POST /agenda/entries); passed, it is not proposed to them again
    // (POST /agenda/activities/{id}/pass, the storm fresh-proposals).
    const done = keep
      ? await command('/agenda/entries', {
          body: {
            title: card.title.slice(0, 120),
            kind: isAgendaKind(card.kind) ? card.kind : 'activity',
            day,
            time: chosenTime(element, card),
            place: card.place && located(card.place) ? card.place : null,
            note: card.summary ? card.summary.slice(0, 2000) : null,
            url: httpLink(card.url),
            source: { provider: 'DATAtourisme', externalId: String(card.id) },
            window: windowOf(card),
          },
          auth,
        })
      : await command(`/agenda/activities/${encodeURIComponent(String(card.id))}/pass`, { auth });
    if (!done) return void useNearDeck.getState().patch(current.serial, { busy: false });
    forgetFound();
    if (keep) show('ok', W.kept.replace('{title}', card.title).replace('{day}', longDay(day, T.locale)));
    // What is kept shows at once on the day's path, when « Aujourd'hui » shows one.
    if (keep) void useTravellerToday.getState().readEntries();
    else hide();
    if (element) {
      element.classList.add(keep ? 'gone-keep' : 'gone-pass');
      await new Promise(resolve =>
        setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220),
      );
    }
    useNearDeck.getState().patch(current.serial, { busy: false, at: current.at + 1 });
    root.current?.querySelector<HTMLElement>('.deck')?.focus({ preventScroll: true });
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.target instanceof Element) || e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      void decide(e.key === 'ArrowRight');
    }
  };

  const head = (
    <div class="deck-head">
      <h3 id="near-deck-title">{deck.kind !== 'closed' && deck.pack === 'sights' ? W.sightsTitle : W.outingsTitle}</h3>
      <button type="button" class="deck-back" data-action="deck-close" aria-label={T.close} onClick={close}>
        <IconSvg path={CLOSE_ICON} />
      </button>
    </div>
  );
  let body = null;
  if (deck.kind === 'loading')
    body = (
      <div class="deck deck-loading" aria-busy="true">
        <p class="deck-loading-text" role="status">
          {W.loading}
        </p>
      </div>
    );
  else if (deck.kind === 'error') body = <p class="alert error">{deck.text}</p>;
  else if (deck.kind === 'read' && deck.at >= deck.cards.length) {
    const { pack, only, asked } = deck;
    const again = (ask: { again?: boolean; wider?: boolean }) => () => {
      useAlert.getState().hide();
      void useNearDeck.getState().openPack(pack, only, { ...asked, ...ask });
    };
    // Nothing (more) to show: said plainly in the middle, with the way on, as a stage's deck says it — the other kind of cards,
    // what was passed seen again, farther around, or back (the owner, 1 January 2027).
    body = (
      <div class="deck-empty">
        <span class="deck-empty-icon" aria-hidden="true">
          <IconSvg path={deck.cards.length ? DONE_ICON : pack === 'events' ? NO_EVENT_ICON : NO_SIGHT_ICON} />
        </span>
        <p class="deck-empty-text" data-deck-end>
          {deck.cards.length ? W.end : pack === 'events' ? W.emptyEvents : W.empty}
        </p>
        <div class="deck-empty-actions">
          <button
            type="button"
            class="pill-btn primary"
            data-action="deck-other"
            onClick={() => {
              useAlert.getState().hide();
              void useNearDeck.getState().openPack(pack === 'events' ? 'sights' : 'events', undefined, asked);
            }}
          >
            {pack === 'events' ? W.sightsTitle : W.outingsTitle}
          </button>
          {!asked.again && (
            <button type="button" class="pill-btn" data-action="deck-again" onClick={again({ again: true })}>
              {W.again}
            </button>
          )}
          {!asked.wider && (
            <button type="button" class="pill-btn" data-action="deck-wider" onClick={again({ wider: true })}>
              {W.wider}
            </button>
          )}
          <button type="button" class="pill-btn" data-action="deck-done" onClick={close}>
            {T.close}
          </button>
        </div>
      </div>
    );
  } else if (deck.kind === 'read') {
    const card = deck.cards[deck.at];
    const act = (keep: boolean) => () => {
      useAlert.getState().hide();
      void decide(keep);
    };
    body = (
      <>
        <div class="deck" tabIndex={0} role="group" aria-label={T.deckHint}>
          <DeckCard key={`${deck.serial}-${deck.at}`} card={card} onDecide={keep => void decide(keep)} />{' '}
          {deck.cards[deck.at + 1] && (
            <DeckCard
              key={`${deck.serial}-${deck.at + 1}-next`}
              card={deck.cards[deck.at + 1]}
              onDecide={() => undefined}
              behind
            />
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
              {T.deckCount.replace('{n}', String(deck.at + 1)).replace('{total}', String(deck.cards.length))}
            </span>
            <button
              type="button"
              class="deck-info"
              data-action="deck-how"
              aria-label={T.deckHow}
              aria-expanded={how ? 'true' : 'false'}
              aria-controls="near-deck-how"
              onClick={() => setHow(!how)}
            >
              i
            </button>
          </span>{' '}
          <button
            type="button"
            class="deck-btn deck-keep"
            data-action="deck-keep"
            aria-label={W.keepOf.replace('{title}', card.title)}
            onClick={act(true)}
          >
            <span class="deck-disc">
              <IconSvg path={KEEP_ICON} />
            </span>
            {T.keep}
          </button>
        </div>
        <div class="deck-how" id="near-deck-how" hidden={!how}>
          <p class="hint">{T.deckHint}</p>
          {deck.source && (
            <p class="hint deck-credit">
              {(deck.pack === 'events' ? T.credit : T.creditSights)
                .replace('{name}', deck.source.name)
                .replace('{licence}', deck.source.licence)}
            </p>
          )}
        </div>
      </>
    );
  }
  return (
    <dialog
      ref={dialog}
      class="trip-deck-sheet"
      aria-labelledby="near-deck-title"
      data-near-deck
      onCancel={e => {
        e.preventDefault();
        close();
      }}
      onClick={e => e.target === dialog.current && close()}
    >
      {shown && (
        <div class="trip-deck" ref={root} onKeyDown={onKeyDown}>
          {head}
          {body}
        </div>
      )}
    </dialog>
  );
}

const MENU: ('events' | 'sights' | 'meals' | 'stays' | 'walk' | 'link')[] = [
  'events',
  'sights',
  'meals',
  'stays',
  'walk',
  'link',
];

/**
 * What to look for around the traveller, as « Flâner à … » offers it at a stage (the owner, 1 January 2027): the same round buttons
 * — the outings, the places to see, the tables (when there are some), where to sleep, the walk (ADR 245), and a link of one's own — in a sheet over the
 * page. The outings, the places and the tables open their deck; where to sleep, the search around the traveller from tonight; a
 * link, kept in their calendar today with the name and the time given. Escape, the backdrop or « × » closes it.
 */
export function NearMenuDialog() {
  const W = todayWords();
  const F = W.finder;
  const menu = useNearDeck(state => state.menu);
  const meals = useNearDeck(state => state.meals);
  const [writing, setWriting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (menu && !box.open) {
      setWriting(false);
      if (box.showModal) box.showModal();
      else box.setAttribute('open', '');
      box.focus();
    }
    if (!menu && box.open) {
      if (box.close) box.close();
      else box.removeAttribute('open');
    }
  }, [menu]);
  const close = () => useNearDeck.getState().closeMenu();
  const cards = (pack: NearPack, only?: NearOnly) => void useNearDeck.getState().openPack(pack, only);
  const point = pointNow();
  const day = today();
  const stays = point
    ? `../search/?${new URLSearchParams({
        ...areaAround(point, 10),
        checkIn: day,
        checkOut: new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10),
      })}`
    : '../search/';
  return (
    <dialog
      ref={dialog}
      class="trip-sheet tt-sheet"
      id="near-menu"
      tabIndex={-1}
      aria-labelledby="near-menu-title"
      onClose={() => useNearDeck.getState().menu && close()}
      onClick={e => e.target === dialog.current && close()}
    >
      {menu && (
        <div class="trip-sheet-body">
          <div class="trip-sheet-head">
            <h2 id="near-menu-title">{W.wanderHere.menuTitle}</h2>
            <button
              type="button"
              class="tt-sheet-close"
              data-action="close-sheet"
              aria-label={F.close}
              title={F.close}
              onClick={close}
            >
              <IconSvg path="M6 6l12 12M18 6 6 18" />
            </button>
          </div>
          <div class="tt-finder">
            <ul class="tt-tiles" aria-label={F.scopesLabel}>
              {MENU.filter(s => s !== 'meals' || meals).map(scope => (
                <li key={scope}>
                  {scope === 'stays' || scope === 'walk' ? (
                    <a
                      class="tt-tile"
                      data-scope={scope}
                      href={scope === 'stays' ? stays : '../walk/'}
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
                      aria-pressed={scope === 'link' ? (writing ? 'true' : 'false') : undefined}
                      aria-haspopup={scope === 'link' ? undefined : 'dialog'}
                      aria-label={scope === 'link' ? F.tiles.link : undefined}
                      onClick={() =>
                        scope === 'link'
                          ? setWriting(true)
                          : cards(
                              scope === 'events' ? 'events' : 'sights',
                              scope === 'meals' ? 'meals' : scope === 'sights' && meals ? 'noMeals' : undefined,
                            )
                      }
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
            {writing && <NearLinkForm onBack={() => setWriting(false)} />}
          </div>
        </div>
      )}
    </dialog>
  );
}

/** A link found elsewhere, kept in the traveller's own calendar today (POST /agenda/entries), with the name and the time given. */
function NearLinkForm({ onBack }: { onBack: () => void }) {
  const W = todayWords();
  const F = W.finder;
  const command = useCommand();
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLInputElement>('#near-url')?.focus();
  }, []);
  const submit = async (e: Event) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const url = String(f.get('url') || '').trim();
    const title = String(f.get('title') || '').trim();
    setBusy(true);
    const done = await command('/agenda/entries', {
      body: {
        title,
        kind: 'activity',
        day: today(),
        time: String(f.get('time') || '') || null,
        url: httpLink(url),
      },
      auth: S().token.get(),
    });
    setBusy(false);
    if (!done) return;
    useAlert
      .getState()
      .show('ok', W.wanderHere.kept.replace('{title}', title).replace('{day}', longDay(today(), words().locale)));
    void useTravellerToday.getState().readEntries();
    useNearDeck.getState().closeMenu();
  };
  return (
    <form ref={form} class="tt-write" id="near-write" aria-labelledby="near-write-title" onSubmit={e => void submit(e)}>
      <h3 id="near-write-title">{F.linkTitle}</h3>
      <p class="muted">{W.wanderHere.linkHint}</p>
      <div class="field">
        <label for="near-url">
          {F.url} <span class="muted">({F.optional})</span>
        </label>
        <input type="url" id="near-url" name="url" inputMode="url" placeholder="https://" maxLength={2000} />
      </div>
      <div class="field">
        <label for="near-name">{F.name}</label>
        <input type="text" id="near-name" name="title" required maxLength={120} />
      </div>
      <div class="field">
        <label for="near-time">
          {F.time} <span class="muted">({F.optional})</span>
        </label>
        <input type="time" id="near-time" name="time" />
      </div>
      <p class="tt-actions">
        <Button type="submit" class="pill-btn primary" busy={busy}>
          {W.wanderHere.linkSend}
        </Button>{' '}
        <button type="button" class="link-btn" data-action="back" onClick={onBack}>
          {F.back}
        </button>
      </p>
    </form>
  );
}
