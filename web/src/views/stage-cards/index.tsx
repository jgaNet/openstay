import { useEffect, useReducer, useRef } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { StageCard, type StageCardWords } from '@web/components/molecules/StageCard';
import { chosenTime, daysOfEvent, windowOf } from '@web/components/molecules/TimeChoice';
import { httpLink, longDay } from '@web/lib/agenda';
import { daysOf, isKind, located, type Place, type Suggestion, type Trip } from '@web/lib/trip';
import type { DeckCardData } from '@web/stores/trip';
import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * Akoste's cards for a stage of a trip, an MCP Apps view (ADR 135, ADR 189, ADR 232): what show_stage_outings or
 * show_stage_sights answers for a stage, one card at a time, as on the trip's page. First the visits proposed to the group for that
 * stage (with a day for the outings, with none for the places to visit), read from the trip through the host (get_trip), each
 * named for who proposed it and why; then the outings or the places DATAtourisme knows around it. A card kept (swiped right, the →
 * key or the button) becomes a visit: a visit proposed is kept (keep_trip_suggestion), anything else is added (add_trip_visits), on
 * the day the card shows or the one chosen among the days it is open. Passed (left), a visit proposed is passed for the whole group
 * (pass_trip_suggestion), an event or a place for the person alone, on this stage (pass_stage_proposal). Each action is a tool of
 * the server run through the host on the person's gesture: the same caller, scopes and rules as the model's call.
 */
interface Words extends ViewTexts, StageCardWords {
  outings: (place: string) => string;
  sights: (place: string) => string;
  count: (n: number, total: number) => string;
  keepOf: (title: string) => string;
  passOf: (title: string) => string;
  hint: string;
  byAssistant: (name: string) => string;
  byMember: (name: string) => string;
  someone: string;
  kept: (title: string, day: string) => string;
  passed: string;
  working: string;
  empty: (place: string) => string;
  end: (place: string) => string;
  keptCount: (n: number) => string;
  tell: string;
  told: (titles: string[], place: string) => string;
  toldNone: (place: string) => string;
  asked: string;
  notAsked: string;
  noTrip: string;
  credit: (name: string, licence: string) => string;
}

type Found = DeckCardData & { openDays?: DeckCardData['days'] };

interface Answer {
  stage: { id: string; place: string; checkIn: string; checkOut: string };
  from?: string;
  to?: string;
  events?: Found[];
  sights?: Found[];
  source?: { name: string; licence: string; url?: string | null } | null;
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement des propositions…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Propositions actualisées.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé',
    failed: 'L’opération n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    outings: place => `Les sorties autour de ${place}`,
    sights: place => `À visiter autour de ${place}`,
    count: (n, total) => `${n} sur ${total}`,
    keep: 'Garder',
    pass: 'Passer',
    keepOf: title => `Garder « ${title} » dans le programme`,
    passOf: title => `Passer « ${title} »`,
    hint: 'Glissez la carte à droite pour la garder, à gauche pour la passer (ou les flèches ← →).',
    day: 'Quel jour ?',
    between: (a, b) => `Du ${a} au ${b}`,
    photo: credit => `Photo : ${credit || 'Wikimedia Commons'}`,
    away: km => `à ${String(km).replace('.', ',')} km`,
    hoursUnknown: 'Horaires inconnus : vérifiez avant d’y aller.',
    byAssistant: name => `Proposé par l’assistant (${name})`,
    byMember: name => `Proposé par ${name}`,
    someone: 'un membre',
    publisher: name => `Proposé par ${name}`,
    openLink: 'Ouvrir le lien',
    kept: (title, day) => `Gardé : ${title}, le ${day}.`,
    passed: 'Passé.',
    working: 'Enregistrement…',
    empty: place => `Rien à proposer autour de ${place} ces jours-là.`,
    end: place => `C’est tout pour ${place}.`,
    keptCount: n =>
      n > 1 ? `${n} visites gardées au programme.` : n === 1 ? '1 visite gardée au programme.' : 'Rien de gardé.',
    tell: 'Envoyer mes choix à l’assistant',
    told: (titles, place) => `J’ai gardé pour ${place} : ${titles.join(', ')}.`,
    toldNone: place => `Je n’ai rien gardé pour ${place}.`,
    asked: 'Message envoyé dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis le message.',
    noTrip: 'Le voyage n’est pas connu : demandez à l’assistant de rouvrir les propositions.',
    credit: (name, licence) => `Source : ${name}, ${licence}`,
    kinds: {
      meal: 'Repas',
      walk: 'Balade',
      culture: 'Culture',
      nature: 'Nature',
      activity: 'Activité',
      shopping: 'Marché et boutiques',
      transport: 'Trajet',
      other: 'Autre',
    },
  },
  en: {
    loading: 'Loading the suggestions…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Suggestions refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused',
    failed: 'The operation did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    outings: place => `Outings around ${place}`,
    sights: place => `Places to visit around ${place}`,
    count: (n, total) => `${n} of ${total}`,
    keep: 'Keep',
    pass: 'Pass',
    keepOf: title => `Keep “${title}” in the plan`,
    passOf: title => `Pass “${title}”`,
    hint: 'Swipe the card right to keep it, left to pass it (or the ← → keys).',
    day: 'Which day?',
    between: (a, b) => `From ${a} to ${b}`,
    photo: credit => `Photo: ${credit || 'Wikimedia Commons'}`,
    away: km => `${km} km away`,
    hoursUnknown: 'Opening hours unknown: check before you go.',
    byAssistant: name => `Proposed by the assistant (${name})`,
    byMember: name => `Proposed by ${name}`,
    someone: 'a member',
    publisher: name => `Proposed by ${name}`,
    openLink: 'Open the link',
    kept: (title, day) => `Kept: ${title}, on ${day}.`,
    passed: 'Passed.',
    working: 'Saving…',
    empty: place => `Nothing to propose around ${place} on those days.`,
    end: place => `That’s all for ${place}.`,
    keptCount: n => (n > 1 ? `${n} visits kept in the plan.` : n === 1 ? '1 visit kept in the plan.' : 'Nothing kept.'),
    tell: 'Send my choices to the assistant',
    told: (titles, place) => `I kept for ${place}: ${titles.join(', ')}.`,
    toldNone: place => `I kept nothing for ${place}.`,
    asked: 'Message sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the message on.',
    noTrip: 'The trip is not known: ask the assistant to open the suggestions again.',
    credit: (name, licence) => `Source: ${name}, ${licence}`,
    kinds: {
      meal: 'Meal',
      walk: 'Walk',
      culture: 'Culture',
      nature: 'Nature',
      activity: 'Activity',
      shopping: 'Markets and shops',
      transport: 'Journey',
      other: 'Other',
    },
  },
};

const PASS_ICON = 'M6 6l12 12M18 6 6 18';
const KEEP_ICON =
  'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.1 0 3.6 1.2 5.3 3.2 1.7-2 3.2-3.2 5.3-3.2 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21Z';

/** A visit proposed, as a card: who proposed it and why, and the stage's days to choose among when it has none. */
function proposal(suggestion: Suggestion, trip: Trip, stage: Answer['stage'], t: Words): DeckCardData {
  const member = (trip.members || []).find(m => m.accountId === suggestion.suggestedBy);
  const planned = new Set((trip.visits || []).map(v => v.day));
  const days = suggestion.day ? [] : daysOf(stage.checkIn, stage.checkOut).slice(0, 90);
  return {
    id: suggestion.id,
    suggestion,
    title: suggestion.title,
    kind: suggestion.kind,
    day: suggestion.day || days.find(d => !planned.has(d)) || stage.checkIn,
    days: days.map(day => ({ day, opens: null, closes: null })),
    time: suggestion.time,
    place: suggestion.place,
    summary: suggestion.note,
    reason: suggestion.reason,
    proposedBy: suggestion.assistant
      ? t.byAssistant(suggestion.assistant)
      : t.byMember((member && member.name) || t.someone),
    url: suggestion.url,
  };
}

/** The deck as this answer and the person's gestures left it: its cards, the one shown, the titles kept. */
type Deck = { cards: DeckCardData[]; at: number; kept: string[]; busy: boolean };

function StageCards({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t, status } = kit;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const pack = Array.isArray(answer.events) ? 'events' : 'sights';
  const stage = answer.stage;
  const tripId = typeof kit.input.tripId === 'string' ? (kit.input.tripId as string) : null;
  const locale = document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR';
  const long = (iso: string) => longDay(iso, locale);
  const found: DeckCardData[] =
    pack === 'events'
      ? answer.events!.map(event => ({ ...event, days: daysOfEvent(event) }))
      : answer.sights!.map(sight => ({ ...sight, days: sight.openDays }));
  // Each answer, and each trip it is read for, deals the deck afresh.
  const dealt = useRef<{ answer: Answer | null; tripId: string | null; deck: Deck; serial: number }>({
    answer: null,
    tripId: null,
    deck: { cards: [], at: 0, kept: [], busy: false },
    serial: 0,
  });
  if (dealt.current.answer !== answer || dealt.current.tripId !== tripId)
    dealt.current = {
      answer,
      tripId,
      deck: { cards: found, at: 0, kept: [], busy: false },
      serial: dealt.current.serial + 1,
    };
  const { deck, serial } = dealt.current;
  const deckRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    void (async () => {
      // The visits proposed for this stage come first: read from the trip, when the host passes the read on.
      const trip = tripId ? await kit.call<Trip>('get_trip', { tripId }) : null;
      if (!current) return;
      if (trip && Array.isArray(trip.suggestions)) {
        const waiting = trip.suggestions
          .filter(s => s.stageId === stage.id && (pack === 'events' ? s.day !== null : s.day === null))
          .map(s => proposal(s, trip, stage, t));
        if (waiting.length && deck.at === 0) {
          deck.cards = [...waiting, ...found];
          redraw(0);
        }
      }
      if (refreshed) status(t.refreshed!);
    })();
    return () => {
      current = false;
    };
  }, [answer, tripId]);

  async function decide(keep: boolean) {
    if (deck.busy || deck.at >= deck.cards.length) return;
    const item = deck.cards[deck.at];
    const node = document.querySelector<HTMLElement>('.card');
    const chosen = node && node.querySelector<HTMLInputElement>('.days input:checked');
    const day = chosen ? chosen.value : (item.day as string);
    const time = chosenTime(node, item);
    if (!tripId) return void status(t.noTrip);
    deck.busy = true;
    let outcome: { data?: unknown; refusal?: { error: string } } = { data: {} };
    status(t.working);
    if (item.suggestion)
      outcome = await kit.command(keep ? 'keep_trip_suggestion' : 'pass_trip_suggestion', {
        tripId,
        suggestionId: item.suggestion.id,
        ...(keep ? { day } : {}),
      });
    else if (keep)
      outcome = await kit.command('add_trip_visits', {
        tripId,
        visits: [
          {
            title: item.title.slice(0, 120),
            kind: isKind(item.kind) ? item.kind : 'activity',
            day,
            time,
            place: located(item.place as Place | null) ? item.place : null,
            note: item.summary ? item.summary.slice(0, 2000) : null,
            url: httpLink(item.url),
            window: windowOf(item),
          },
        ],
      });
    else outcome = await kit.command('pass_stage_proposal', { tripId, stageId: stage.id, proposalId: item.id });
    if (outcome.refusal) {
      deck.busy = false;
      if (node) {
        node.style.transform = '';
        node.dataset.lean = '';
      }
      return void status(`${t.refused}${t.colon}${outcome.refusal.error}`);
    }
    if (keep) deck.kept.push(item.title);
    status(keep ? t.kept(item.title, long(day)) : t.passed);
    if (node && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.style.transform = '';
      node.classList.add(keep ? 'gone-keep' : 'gone-pass');
      await new Promise(resolve => setTimeout(resolve, 220));
    }
    deck.busy = false;
    deck.at += 1;
    redraw(0);
    deckRef.current?.focus({ preventScroll: true });
  }

  const { cards, at, kept } = deck;
  const place = stage.place;
  const title = <h1>{(pack === 'events' ? t.outings : t.sights)(place)}</h1>;
  const credit = answer.source ? (
    <p class="muted">
      <a href={httpLink(answer.source.url) || '#'} target="_blank" rel="noopener noreferrer">
        {t.credit(answer.source.name, answer.source.licence)}
      </a>
    </p>
  ) : null;
  if (at >= cards.length)
    return (
      <>
        {title}
        <p data-end="">{cards.length ? `${t.end(place)} ${t.keptCount(kept.length)}` : t.empty(place)}</p>
        {cards.length ? (
          <div class="row">
            <button
              type="button"
              data-action="tell"
              onClick={async () =>
                status(
                  (await kit.message(kept.length ? t.told(kept, place) : t.toldNone(place))) ? t.asked : t.notAsked,
                )
              }
            >
              {t.tell}
            </button>
          </div>
        ) : null}
        {credit}
        <Toolbar />
      </>
    );
  const item = cards[at];
  return (
    <>
      {title}
      <div class="progress" aria-hidden="true">
        <span style={`width: ${Math.round(((at + 1) / cards.length) * 100)}%`} />
      </div>
      <div
        ref={deckRef}
        class="deck"
        tabIndex={0}
        role="group"
        aria-label={t.hint}
        onKeyDown={e => {
          if (e.target instanceof Element && e.target.closest('input')) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            void decide(e.key === 'ArrowRight');
          }
        }}
      >
        {cards[at + 1] ? <div class="under" aria-hidden="true" /> : null}
        <StageCard key={`${serial}-${at}`} item={item} locale={locale} t={t} onDecide={keep => void decide(keep)} />
      </div>
      <div class="actions">
        <button
          type="button"
          class="round pass"
          data-action="pass"
          aria-label={t.passOf(item.title)}
          onClick={() => void decide(false)}
        >
          <span class="disc">
            <IconSvg path={PASS_ICON} />
          </span>
          {t.pass}
        </button>
        <span class="count" data-count="">
          {t.count(at + 1, cards.length)}
        </span>
        <button
          type="button"
          class="round keep"
          data-action="keep"
          aria-label={t.keepOf(item.title)}
          onClick={() => void decide(true)}
        >
          <span class="disc">
            <IconSvg path={KEEP_ICON} />
          </span>
          {t.keep}
        </button>
      </div>
      <p class="muted hint">{t.hint}</p>
      {credit}
      <Toolbar />
    </>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-stage-cards',
  tool: answer => (answer && Array.isArray(answer.events) ? 'show_stage_outings' : 'show_stage_sights'),
  texts: TEXTS,
  argsOf: (_answer, input) =>
    input.tripId && input.stageId
      ? { tripId: input.tripId, stageId: input.stageId, ...(input.lang ? { lang: input.lang } : {}) }
      : null,
  isAnswer: data => data && data.stage && (Array.isArray(data.events) || Array.isArray(data.sights)),
  View: StageCards,
});
