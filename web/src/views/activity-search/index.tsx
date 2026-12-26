import { useEffect, useReducer, useRef } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { StageCard, type StageCardWords } from '@web/components/molecules/StageCard';
import { chosenTime, daysOfEvent, windowOf } from '@web/components/molecules/TimeChoice';
import { httpLink, isAgendaKind, longDay, type AgendaTrip } from '@web/lib/agenda';
import type { DeckCardData } from '@web/stores/trip';
import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * Akoste's things to do around a place, an MCP Apps view (ADR 135, ADR 193, ADR 232): what show_activity_search answers, with no
 * trip needed, one card at a time as the cards of a stage are (StageCard). Swiped right, the → key or « Ajouter », a card is added
 * to the person's own calendar (add_calendar_entry); left, the ← key or « Passer », it is passed (pass_activity) and no longer
 * proposed to the person. When the person has a trip on its day (read with get_my_calendar), « Associer au voyage » adds it and
 * attaches it to that trip (attach_calendar_entry_to_trip). The deck moves on only once Akoste answered. Each action is a tool of
 * the server run through the host on the person's gesture: the same caller, scopes and rules as the model's call.
 */
interface Words extends ViewTexts, StageCardWords {
  title: (place?: string | null) => string;
  today: (place?: string | null) => string;
  fromStage: (trip: string | null) => string;
  fromClient: string;
  days: (a: string, b: string) => string;
  all: string;
  events: string;
  sights: string;
  passOf: (title: string) => string;
  add: string;
  count: (n: number, total: number) => string;
  hint: string;
  addedCount: (n: number) => string;
  passed: string;
  addOf: (title: string) => string;
  attach: (name: string) => string;
  working: string;
  added: (title: string, day: string) => string;
  attached: (title: string, name: string) => string;
  already: string;
  open: (opens: string, closes: string | null) => string;
  empty: string;
  allPassed: string;
  credit: (name: string, licence: string) => string;
  tell: string;
  told: (titles: string[]) => string;
  toldNone: string;
  asked: string;
  notAsked: string;
}

/** A thing to do found around a place (GET /activities): an outing, or a place to visit with the days it is open. */
type Found = DeckCardData & { day: string; openDays?: { day: string; opens: string | null; closes: string | null }[] };

/** Where « Que faire aujourd'hui ? » looked, and how it knew (show_things_to_do_today, ADR 233). */
type Around =
  | { source: 'given'; name: string | null }
  | { source: 'stage'; name: string | null; tripId: string; tripName: string | null }
  | { source: 'client'; name: string | null };

interface Answer {
  around?: Around;
  place: { name?: string | null; lat?: number; lng?: number };
  from: string;
  to: string;
  events: Found[];
  sights: Found[];
  source?: { name: string; licence: string; url?: string | null } | null;
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Recherche des activités…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Activités actualisées.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé',
    failed: 'L’opération n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: place => (place ? `À faire autour de ${place}` : 'À faire autour de vous'),
    today: place => (place ? `Que faire aujourd’hui autour de ${place} ?` : 'Que faire aujourd’hui autour de vous ?'),
    fromStage: trip => (trip ? `D’après votre étape du voyage ${trip}.` : 'D’après votre étape de ce soir.'),
    fromClient:
      'D’après la position approximative transmise par l’assistant : dites-lui où vous êtes si ce n’est pas là.',
    days: (a, b) => (a === b ? `Le ${a}` : `Du ${a} au ${b}`),
    all: 'Tout',
    events: 'Sorties',
    sights: 'À visiter',
    keep: 'Ajouter',
    pass: 'Passer',
    passOf: title => `Passer « ${title} »`,
    add: 'Ajouter',
    addOf: title => `Ajouter « ${title} » à mon calendrier`,
    count: (n, total) => `${n} sur ${total}`,
    hint: 'Glissez la carte à droite pour l’ajouter à votre calendrier, à gauche pour la passer (ou les flèches ← →).',
    addedCount: n =>
      n > 1 ? `${n} ajoutées à votre calendrier.` : n === 1 ? '1 ajoutée à votre calendrier.' : 'Rien d’ajouté.',
    day: 'Quel jour ?',
    between: (a, b) => `Du ${a} au ${b}`,
    attach: name => `Associer au voyage ${name}`,
    working: 'Enregistrement…',
    added: (title, day) => `Ajouté à votre calendrier : ${title}, le ${day}.`,
    attached: (title, name) => `Ajouté au voyage ${name} : ${title}.`,
    already: 'Déjà dans votre calendrier ce jour-là.',
    passed: 'Passé.',
    away: km => `à ${String(km).replace('.', ',')} km`,
    open: (opens, closes) => `ouvert ${opens}–${closes || ''}`,
    hoursUnknown: 'Horaires inconnus : vérifiez avant d’y aller.',
    openLink: 'Ouvrir le lien',
    publisher: name => `Proposé par ${name}`,
    photo: credit => `Photo : ${credit || 'Wikimedia Commons'}`,
    empty: 'Rien à proposer ces jours-là autour de ce lieu.',
    allPassed: 'C’est tout pour ces jours-là.',
    credit: (name, licence) => `Source : ${name}, ${licence}`,
    tell: 'Envoyer mes choix à l’assistant',
    told: titles => `J’ai ajouté à mon calendrier : ${titles.join(', ')}.`,
    toldNone: 'Je n’ai rien ajouté à mon calendrier.',
    asked: 'Message envoyé dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis le message.',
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
    loading: 'Looking for things to do…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Things to do refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused',
    failed: 'The operation did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: place => (place ? `Things to do around ${place}` : 'Things to do around you'),
    today: place => (place ? `What to do today around ${place}?` : 'What to do today around you?'),
    fromStage: trip => (trip ? `From your stage of the trip ${trip}.` : 'From tonight’s stage.'),
    fromClient: 'From the rough position the assistant passed on: tell it where you are if that is not it.',
    days: (a, b) => (a === b ? `On ${a}` : `From ${a} to ${b}`),
    all: 'All',
    events: 'Outings',
    sights: 'To visit',
    keep: 'Add',
    pass: 'Pass',
    passOf: title => `Pass “${title}”`,
    add: 'Add',
    addOf: title => `Add “${title}” to my calendar`,
    count: (n, total) => `${n} of ${total}`,
    hint: 'Swipe the card right to add it to your calendar, left to pass it (or the ← → keys).',
    addedCount: n =>
      n > 1 ? `${n} added to your calendar.` : n === 1 ? '1 added to your calendar.' : 'Nothing added.',
    day: 'Which day?',
    between: (a, b) => `From ${a} to ${b}`,
    attach: name => `Add to the trip ${name}`,
    working: 'Saving…',
    added: (title, day) => `Added to your calendar: ${title}, on ${day}.`,
    attached: (title, name) => `Added to the trip ${name}: ${title}.`,
    already: 'Already in your calendar that day.',
    passed: 'Passed.',
    away: km => `${km} km away`,
    open: (opens, closes) => `open ${opens}–${closes || ''}`,
    hoursUnknown: 'Opening hours unknown: check before you go.',
    openLink: 'Open the link',
    publisher: name => `Proposed by ${name}`,
    photo: credit => `Photo: ${credit || 'Wikimedia Commons'}`,
    empty: 'Nothing to propose around this place on those days.',
    allPassed: 'That’s all for those days.',
    credit: (name, licence) => `Source: ${name}, ${licence}`,
    tell: 'Send my choices to the assistant',
    told: titles => `I added to my calendar: ${titles.join(', ')}.`,
    toldNone: 'I added nothing to my calendar.',
    asked: 'Message sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the message on.',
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

type Filter = 'all' | 'events' | 'sights';

const PASS_ICON = 'M6 6l12 12M18 6 6 18';
const ADD_ICON = 'M12 5v14M5 12h14';

/** What the person did with this answer's cards: the filter, what was decided (added or passed), what was added; the trips. */
type Gestures = {
  filter: Filter;
  decided: Set<string>;
  added: { title: string; said: string }[];
  busy: boolean;
  trips: AgendaTrip[];
  serial: number;
};
const fresh = (serial: number): Gestures => ({
  filter: 'all',
  decided: new Set(),
  added: [],
  busy: false,
  trips: [],
  serial,
});

type Card = Found & { pack: 'events' | 'sights' };

const kindOf = (item: { kind?: string }) => (isAgendaKind(item.kind) ? item.kind : 'activity');

function ActivitySearch({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t, status } = kit;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // Each answer deals the deck afresh: nothing added or passed.
  const gestures = useRef<{ answer: Answer | null; state: Gestures }>({ answer: null, state: fresh(0) });
  if (gestures.current.answer !== answer)
    gestures.current = { answer, state: fresh(gestures.current.state.serial + 1) };
  const state = gestures.current.state;
  const deckRef = useRef<HTMLDivElement>(null);
  const locale = document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR';
  const long = (iso: string) => longDay(iso, locale);
  // A place to visit is shown on the day asked, with its hours that day.
  const cards: Card[] = [
    ...answer.events.map(e => ({ ...e, days: daysOfEvent(e), pack: 'events' as const })),
    ...answer.sights.map(s => {
      const hours = (s.openDays || []).find(d => d.day === s.day);
      return {
        ...s,
        pack: 'sights' as const,
        time: hours && hours.opens ? hours.opens : null,
        endTime: hours && hours.opens ? hours.closes : null,
      };
    }),
  ];

  useEffect(() => {
    let current = true;
    void (async () => {
      const calendar = await kit.call<{ trips?: AgendaTrip[] }>('get_my_calendar', {
        from: answer.from,
        to: answer.to,
      });
      if (!current) return;
      if (calendar && Array.isArray(calendar.trips)) {
        state.trips = calendar.trips;
        redraw(0);
      }
      if (refreshed) status(t.refreshed!);
    })();
    return () => {
      current = false;
    };
  }, [answer]);

  function entryOf(item: Card) {
    const node = document.querySelector<HTMLElement>('.card');
    const chosen = node && node.querySelector<HTMLInputElement>('.days input:checked');
    return {
      title: item.title.slice(0, 120),
      kind: kindOf(item),
      day: chosen ? chosen.value : item.day,
      time: chosenTime(node, item),
      place:
        item.place && Number.isFinite(item.place.lat) && Number.isFinite(item.place.lng)
          ? { name: item.place.name, lat: item.place.lat, lng: item.place.lng }
          : null,
      note: item.summary ? item.summary.slice(0, 2000) : null,
      url: httpLink(item.url),
      source: {
        provider: answer.source ? answer.source.name : 'DATAtourisme',
        externalId: String(item.id).slice(0, 200),
      },
      window: windowOf(item),
    };
  }

  /** The card leaves the deck to one side, then the next one shows. */
  async function leave(keep: boolean) {
    const node = document.querySelector<HTMLElement>('.card');
    if (node && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      node.style.transform = '';
      node.classList.add(keep ? 'gone-keep' : 'gone-pass');
      await new Promise(resolve => setTimeout(resolve, 220));
    }
  }

  /** Puts the card back where it was, after a refusal. */
  function back() {
    const node = document.querySelector<HTMLElement>('.card');
    if (node) {
      node.style.transform = '';
      node.dataset.lean = '';
    }
  }

  async function decide(item: Card, keep: boolean, trip: AgendaTrip | null = null) {
    if (state.busy || state.decided.has(item.id)) return;
    state.busy = true;
    if (keep) {
      status(t.working);
      const kept = await kit.command<{ id?: string }>('add_calendar_entry', entryOf(item));
      if (kept.refusal) {
        state.busy = false;
        back();
        return void status(
          kept.refusal.error === 'DuplicateAgendaEntry' ? t.already : `${t.refused}${t.colon}${kept.refusal.error}`,
        );
      }
      const id = kept.data && kept.data.id;
      let attachedTo: string | null = null;
      if (trip && id) {
        const attached = await kit.command('attach_calendar_entry_to_trip', { entryId: id, tripId: trip.id });
        if (attached.refusal) status(`${t.refused}${t.colon}${attached.refusal.error}`);
        else attachedTo = trip.name;
      }
      const said = attachedTo ? t.attached(item.title, attachedTo) : t.added(item.title, long(item.day));
      state.added.push({ title: item.title, said });
      if (!trip || attachedTo) status(said);
    } else {
      // Passed: the person's searches no longer propose it (the storm fresh-proposals).
      const passed = await kit.command('pass_activity', { activityId: String(item.id) });
      if (passed.refusal) {
        state.busy = false;
        back();
        return void status(`${t.refused}${t.colon}${passed.refusal.error}`);
      }
      status(t.passed);
    }
    await leave(keep);
    state.decided.add(item.id);
    state.busy = false;
    redraw(0);
    deckRef.current?.focus({ preventScroll: true });
  }

  const inFilter = cards.filter(c => state.filter === 'all' || c.pack === state.filter);
  const left = inFilter.filter(c => !state.decided.has(c.id));
  const item = left[0];
  const at = inFilter.length - left.length;
  const tab = (key: Filter, label: string, n: number) => (
    <button
      type="button"
      aria-pressed={state.filter === key ? 'true' : 'false'}
      data-filter={key}
      onClick={() => {
        state.filter = key;
        redraw(0);
      }}
    >
      {`${label} (${n})`}
    </button>
  );
  const titles = state.added.map(a => a.title);
  const trips = item ? state.trips.filter(trip => trip.from <= item.day && item.day <= trip.to) : [];
  return (
    <>
      <h1>{(answer.around ? t.today : t.title)(answer.place && answer.place.name)}</h1>
      <p class="muted lead">{t.days(long(answer.from), long(answer.to))}</p>
      {answer.around && answer.around.source !== 'given' ? (
        <p class="muted around" data-around={answer.around.source}>
          {answer.around.source === 'stage' ? t.fromStage(answer.around.tripName) : t.fromClient}
        </p>
      ) : null}
      {cards.length ? (
        <div class="tabs" role="group">
          {tab('all', t.all, cards.length)}
          {tab('events', t.events, answer.events.length)}
          {tab('sights', t.sights, answer.sights.length)}
        </div>
      ) : null}
      {item ? (
        <>
          <div class="progress" aria-hidden="true">
            <span style={`width: ${Math.round(((at + 1) / inFilter.length) * 100)}%`} />
          </div>
          <div
            ref={deckRef}
            class="deck"
            tabIndex={0}
            role="group"
            aria-label={t.hint}
            onKeyDown={e => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                void decide(item, e.key === 'ArrowRight');
              }
            }}
          >
            {left[1] ? <div class="under" aria-hidden="true" /> : null}
            <StageCard
              key={`${state.serial}-${item.id}`}
              item={item}
              locale={locale}
              t={t}
              onDecide={keep => void decide(item, keep)}
            />
          </div>
          <div class="actions">
            <button
              type="button"
              class="round pass"
              data-action="pass"
              aria-label={t.passOf(item.title)}
              onClick={() => void decide(item, false)}
            >
              <span class="disc">
                <IconSvg path={PASS_ICON} />
              </span>
              {t.pass}
            </button>
            <span class="count" data-count="">
              {t.count(at + 1, inFilter.length)}
            </span>
            <button
              type="button"
              class="round keep"
              data-action="add"
              aria-label={t.addOf(item.title)}
              onClick={() => void decide(item, true)}
            >
              <span class="disc">
                <IconSvg path={ADD_ICON} />
              </span>
              {t.add}
            </button>
          </div>
          {trips.length ? (
            <div class="row trips">
              {trips.map(trip => (
                <button
                  type="button"
                  data-action="attach"
                  data-trip={trip.id}
                  onClick={() => void decide(item, true, trip)}
                >
                  {t.attach(trip.name)}
                </button>
              ))}
            </div>
          ) : null}
          <p class="muted hint">{t.hint}</p>
        </>
      ) : (
        <p data-end="">{cards.length ? `${t.allPassed} ${t.addedCount(titles.length)}` : t.empty}</p>
      )}
      {state.added.length ? (
        <ul class="added" data-added="">
          {state.added.map(a => (
            <li>{a.said}</li>
          ))}
        </ul>
      ) : null}
      {cards.length ? (
        <div class="row">
          <button
            type="button"
            data-action="tell"
            onClick={async () =>
              status((await kit.message(titles.length ? t.told(titles) : t.toldNone)) ? t.asked : t.notAsked)
            }
          >
            {t.tell}
          </button>
        </div>
      ) : null}
      {answer.source ? (
        <p class="foot">
          <a href={httpLink(answer.source.url) || '#'} target="_blank" rel="noopener noreferrer">
            {t.credit(answer.source.name, answer.source.licence)}
          </a>
        </p>
      ) : null}
      <Toolbar />
    </>
  );
}

const finite = (value: unknown): value is number => Number.isFinite(value);

akosteView<Answer, Words>({
  appName: 'akoste-activity-search',
  tool: answer => (answer && answer.around ? 'show_things_to_do_today' : 'show_activity_search'),
  texts: TEXTS,
  // Refreshed with what was asked; « Que faire aujourd'hui ? » with the place it found, so a refresh looks at the same place.
  argsOf: (answer, input) =>
    answer && answer.around
      ? finite(answer.place.lat) && finite(answer.place.lng)
        ? {
            lat: answer.place.lat,
            lng: answer.place.lng,
            ...(answer.place.name ? { place: answer.place.name } : {}),
            ...(input.lang ? { lang: input.lang } : {}),
          }
        : null
      : finite(input.lat) && finite(input.lng)
        ? {
            lat: input.lat,
            lng: input.lng,
            ...(input.place ? { place: input.place } : {}),
            ...(input.from ? { from: input.from } : {}),
            ...(input.to ? { to: input.to } : {}),
            ...(input.lang ? { lang: input.lang } : {}),
          }
        : null,
  isAnswer: data => data && data.place && Array.isArray(data.events) && Array.isArray(data.sights),
  View: ActivitySearch,
});
