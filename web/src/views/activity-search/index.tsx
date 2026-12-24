import { useEffect, useReducer, useRef } from 'preact/hooks';

import { ActivityCard, type Activity } from '@web/components/molecules/ActivityCard';
import { httpLink, isAgendaKind, longDay, type AgendaTrip } from '@web/lib/agenda';
import { akosteView, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * Akoste's things to do around a place, an MCP Apps view (ADR 135, ADR 193, ADR 232): what show_activity_search answers, with no
 * trip needed. Each card says what it is, when, where and how far, and offers « Passer » (hidden from the list, nothing kept),
 * « Ajouter au calendrier » (add_calendar_entry, in the person's own calendar), « Voir les détails » and, when the person has a
 * trip on that day (read with get_my_calendar), « Associer au voyage » (kept, then attached with attach_calendar_entry_to_trip).
 * A card says it is added only once Akoste answered. Each action is a tool of the server run through the host on the person's
 * gesture: the same caller, scopes and rules as the model's call.
 */
interface Words extends ViewTexts {
  title: (place?: string | null) => string;
  days: (a: string, b: string) => string;
  all: string;
  events: string;
  sights: string;
  pass: string;
  passOf: (title: string) => string;
  add: string;
  addOf: (title: string) => string;
  details: string;
  hide: string;
  attach: (name: string) => string;
  working: string;
  added: (title: string, day: string) => string;
  attached: (title: string, name: string) => string;
  already: string;
  passed: string;
  away: (km: number) => string;
  open: (opens: string, closes: string | null) => string;
  hoursUnknown: string;
  openLink: string;
  publisher: (name: string) => string;
  photo: (credit: string) => string;
  empty: string;
  allPassed: string;
  credit: (name: string, licence: string) => string;
  tell: string;
  told: (titles: string[]) => string;
  toldNone: string;
  asked: string;
  notAsked: string;
  kinds: Record<string, string>;
}

type Found = Omit<Activity, 'pack'>;

interface Answer {
  place: { name?: string | null };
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
    days: (a, b) => (a === b ? `Le ${a}` : `Du ${a} au ${b}`),
    all: 'Tout',
    events: 'Sorties',
    sights: 'À visiter',
    pass: 'Passer',
    passOf: title => `Passer « ${title} »`,
    add: 'Ajouter au calendrier',
    addOf: title => `Ajouter « ${title} » à mon calendrier`,
    details: 'Voir les détails',
    hide: 'Masquer les détails',
    attach: name => `Associer au voyage ${name}`,
    working: 'Enregistrement…',
    added: (title, day) => `Ajouté à votre calendrier : ${title}, le ${day}.`,
    attached: (title, name) => `Ajouté au voyage ${name} : ${title}.`,
    already: 'Déjà dans votre calendrier ce jour-là.',
    passed: 'Passé.',
    away: km => `à ${String(km).replace('.', ',')} km`,
    open: (opens, closes) => `ouvert ${opens}–${closes || ''}`,
    hoursUnknown: 'Horaires inconnus : vérifiez avant d’y aller.',
    openLink: 'Ouvrir la page',
    publisher: name => `Publié par ${name}`,
    photo: credit => `Photo : ${credit || 'Wikimedia Commons'}`,
    empty: 'Rien à proposer ces jours-là autour de ce lieu.',
    allPassed: 'Vous avez tout passé.',
    credit: (name, licence) => `Source : ${name}, ${licence}`,
    tell: 'Le dire dans la conversation',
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
    days: (a, b) => (a === b ? `On ${a}` : `From ${a} to ${b}`),
    all: 'All',
    events: 'Outings',
    sights: 'To visit',
    pass: 'Pass',
    passOf: title => `Pass “${title}”`,
    add: 'Add to my calendar',
    addOf: title => `Add “${title}” to my calendar`,
    details: 'See the details',
    hide: 'Hide the details',
    attach: name => `Add to the trip ${name}`,
    working: 'Saving…',
    added: (title, day) => `Added to your calendar: ${title}, on ${day}.`,
    attached: (title, name) => `Added to the trip ${name}: ${title}.`,
    already: 'Already in your calendar that day.',
    passed: 'Passed.',
    away: km => `${km} km away`,
    open: (opens, closes) => `open ${opens}–${closes || ''}`,
    hoursUnknown: 'Opening hours unknown: check before you go.',
    openLink: 'Open the page',
    publisher: name => `Published by ${name}`,
    photo: credit => `Photo: ${credit || 'Wikimedia Commons'}`,
    empty: 'Nothing to propose around this place on those days.',
    allPassed: 'You passed everything.',
    credit: (name, licence) => `Source: ${name}, ${licence}`,
    tell: 'Say it in the conversation',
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

/** What the person did with this answer's cards: the filter, what was passed, added, unfolded; the trips on its days. */
type Gestures = {
  filter: Filter;
  passed: Set<string>;
  added: Map<string, { id: string | undefined; trip: string | null }>;
  open: Set<string>;
  busy: boolean;
  trips: AgendaTrip[];
};
const fresh = (): Gestures => ({
  filter: 'all',
  passed: new Set(),
  added: new Map(),
  open: new Set(),
  busy: false,
  trips: [],
});

const kindOf = (item: { kind?: string }) => (isAgendaKind(item.kind) ? item.kind : 'activity');

function ActivitySearch({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t, status } = kit;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // Each answer starts afresh: nothing passed, added or unfolded.
  const gestures = useRef<{ answer: Answer | null; state: Gestures }>({ answer: null, state: fresh() });
  if (gestures.current.answer !== answer) gestures.current = { answer, state: fresh() };
  const state = gestures.current.state;
  const locale = document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR';
  const long = (iso: string) => longDay(iso, locale);
  const cards: Activity[] = [
    ...answer.events.map(e => ({ ...e, pack: 'events' as const })),
    ...answer.sights.map(s => ({ ...s, pack: 'sights' as const, time: null })),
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

  function entryOf(item: Activity) {
    return {
      title: item.title.slice(0, 120),
      kind: kindOf(item),
      day: item.day,
      time: item.time || null,
      place: item.place && Number.isFinite(item.place.lat) && Number.isFinite(item.place.lng) ? item.place : null,
      note: item.summary ? item.summary.slice(0, 2000) : null,
      url: httpLink(item.url),
      source: {
        provider: answer.source ? answer.source.name : 'DATAtourisme',
        externalId: String(item.id).slice(0, 200),
      },
    };
  }

  async function add(item: Activity, trip: AgendaTrip | null) {
    if (state.busy) return;
    state.busy = true;
    status(t.working);
    let id = state.added.get(item.id)?.id;
    if (!id) {
      const kept = await kit.command<{ id?: string }>('add_calendar_entry', entryOf(item));
      if (kept.refusal) {
        state.busy = false;
        return void status(
          kept.refusal.error === 'DuplicateAgendaEntry' ? t.already : `${t.refused}${t.colon}${kept.refusal.error}`,
        );
      }
      id = kept.data && kept.data.id;
      state.added.set(item.id, { id, trip: null });
    }
    if (trip && id) {
      const attached = await kit.command('attach_calendar_entry_to_trip', { entryId: id, tripId: trip.id });
      state.busy = false;
      if (attached.refusal) {
        redraw(0);
        return void status(`${t.refused}${t.colon}${attached.refusal.error}`);
      }
      state.added.set(item.id, { id, trip: trip.name });
      redraw(0);
      return void status(t.attached(item.title, trip.name));
    }
    state.busy = false;
    redraw(0);
    status(t.added(item.title, long(item.day)));
  }

  function card(item: Activity) {
    const kind = kindOf(item);
    const added = state.added.get(item.id);
    const open = state.open.has(item.id);
    const trips = state.trips.filter(trip => trip.from <= item.day && item.day <= trip.to);
    const hours = item.pack === 'sights' ? (item.openDays || []).find(d => d.day === item.day) : null;
    const when = [
      long(item.day),
      item.time ? item.time : null,
      hours && hours.opens ? t.open(hours.opens, hours.closes) : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <ActivityCard
        key={item.id}
        item={item}
        kind={kind}
        kindLabel={t.kinds[kind]}
        when={when}
        away={typeof item.distanceKm === 'number' ? t.away(item.distanceKm) : null}
        details={open ? t : null}
        done={added ? (added.trip ? t.attached(item.title, added.trip) : t.added(item.title, long(item.day))) : null}
      >
        {added ? null : (
          <button
            type="button"
            data-action="pass"
            aria-label={t.passOf(item.title)}
            onClick={() => {
              state.passed.add(item.id);
              redraw(0);
              status(t.passed);
            }}
          >
            {t.pass}
          </button>
        )}
        {added ? null : (
          <button
            type="button"
            class="primary"
            data-action="add"
            aria-label={t.addOf(item.title)}
            onClick={() => void add(item, null)}
          >
            {t.add}
          </button>
        )}
        <button
          type="button"
          data-action="details"
          aria-expanded={open ? 'true' : 'false'}
          onClick={() => {
            if (open) state.open.delete(item.id);
            else state.open.add(item.id);
            redraw(0);
          }}
        >
          {open ? t.hide : t.details}
        </button>
        {added && added.trip
          ? null
          : trips.map(trip => (
              <button type="button" data-action="attach" data-trip={trip.id} onClick={() => void add(item, trip)}>
                {t.attach(trip.name)}
              </button>
            ))}
      </ActivityCard>
    );
  }

  const shown = cards.filter(c => !state.passed.has(c.id) && (state.filter === 'all' || c.pack === state.filter));
  const titles = cards.filter(c => state.added.has(c.id)).map(c => c.title);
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
  return (
    <>
      <h1>{t.title(answer.place && answer.place.name)}</h1>
      <p class="muted lead">{t.days(long(answer.from), long(answer.to))}</p>
      <div class="tabs" role="group">
        {tab('all', t.all, cards.length)}
        {tab('events', t.events, answer.events.length)}
        {tab('sights', t.sights, answer.sights.length)}
      </div>
      {shown.length ? (
        <ul class="list">{shown.map(card)}</ul>
      ) : (
        <p data-empty="">{cards.length ? t.allPassed : t.empty}</p>
      )}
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
  tool: () => 'show_activity_search',
  texts: TEXTS,
  argsOf: (_answer, input) =>
    finite(input.lat) && finite(input.lng)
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
