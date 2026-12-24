import { useEffect, useReducer, useRef } from 'preact/hooks';

import { AgendaItemCard } from '@web/components/molecules/AgendaItemCard';
import { AgendaMonth } from '@web/components/molecules/AgendaMonth';
import {
  addDays,
  agendaKindOf,
  endOf,
  firstOfMonth,
  formatDay,
  httpLink,
  itemsOn,
  longDay,
  monday,
  rangeOf,
  today as localToday,
  type Agenda,
  type AgendaItem,
} from '@web/lib/agenda';
import { akosteView, type Kit, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';

/**
 * Akoste's personal calendar, an MCP Apps view (ADR 135, ADR 193, ADR 232): what show_my_calendar answers, by list, day, week or
 * month. The person's own entries beside, read-only, the stages and visits of the trips they belong to, each in the colour of its
 * kind; what is booked apart from what is only planned, what overlaps flagged. Today is the person's own day, as their device says
 * it. Moving in time reads the calendar again through the host (get_my_calendar); an entry is removed (remove_calendar_entry) or
 * attached to a trip (attach_calendar_entry_to_trip), a trip's visit detached into the calendar (detach_calendar_entry_from_trip),
 * each on the person's gesture, said done only once Akoste answered.
 */
type Mode = 'list' | 'day' | 'week' | 'month';

interface Words extends ViewTexts {
  title: string;
  modes: Record<Mode, string>;
  previous: string;
  next: string;
  today: string;
  todayTag: string;
  empty: string;
  emptyDay: string;
  booked: string;
  planned: string;
  toBook: string;
  overlaps: string;
  allDay: string;
  stay: (a: string, b: string) => string;
  trip: (name: string) => string;
  mine: string;
  remove: string;
  confirmRemove: string;
  removed: (title: string) => string;
  attach: (name: string) => string;
  attached: (title: string, name: string) => string;
  detach: string;
  detached: (title: string) => string;
  working: string;
  more: (n: number) => string;
  legendBooked: string;
  legendPlanned: string;
  openLink: string;
  subscribe: string;
  subscribeAsk: string;
  subscribeNote: string;
  asked: string;
  notAsked: string;
  kinds: Record<string, string>;
}

interface Answer extends Agenda {
  today: string;
  from?: string;
  to?: string | null;
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement du calendrier…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Calendrier actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé',
    failed: 'L’opération n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    title: 'Mon calendrier',
    modes: { list: 'Liste', day: 'Jour', week: 'Semaine', month: 'Mois' },
    previous: 'Précédent',
    next: 'Suivant',
    today: 'Aujourd’hui',
    todayTag: 'aujourd’hui',
    empty: 'Rien de prévu. Demandez à l’assistant des idées de sorties pour l’ajouter ici.',
    emptyDay: 'Rien ce jour-là.',
    booked: 'Réservé',
    planned: 'Prévu',
    toBook: 'À réserver',
    overlaps: 'Chevauche',
    allDay: 'Journée',
    stay: (a, b) => `Séjour du ${a} au ${b}`,
    trip: name => `Voyage : ${name}`,
    mine: 'Personnel',
    remove: 'Retirer',
    confirmRemove: 'Confirmer le retrait',
    removed: title => `Retiré : ${title}.`,
    attach: name => `Associer à ${name}`,
    attached: (title, name) => `Associé au voyage ${name} : ${title}.`,
    detach: 'Détacher du voyage',
    detached: title => `Revenu dans votre calendrier : ${title}.`,
    working: 'Enregistrement…',
    more: n => `+${n}`,
    legendBooked: 'Réservé',
    legendPlanned: 'Prévu, pas encore réservé',
    openLink: 'Ouvrir le lien',
    subscribe: 'Ajouter à mon agenda (Google, Apple, Outlook)',
    subscribeAsk:
      'Donne-moi le lien pour abonner mon agenda (Google, Apple ou Outlook) à tout mon calendrier Akoste : mes activités et tous mes voyages.',
    subscribeNote: 'Un seul lien regroupe vos activités et tous vos voyages ; il se met à jour tout seul.',
    asked: 'Demandé dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
    kinds: {
      meal: 'Repas',
      walk: 'Balade',
      culture: 'Culture',
      nature: 'Nature',
      activity: 'Activité',
      shopping: 'Marché et boutiques',
      transport: 'Trajet',
      other: 'Autre',
      stage: 'Étape',
    },
  },
  en: {
    loading: 'Loading the calendar…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Calendar refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused',
    failed: 'The operation did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    title: 'My calendar',
    modes: { list: 'List', day: 'Day', week: 'Week', month: 'Month' },
    previous: 'Previous',
    next: 'Next',
    today: 'Today',
    todayTag: 'today',
    empty: 'Nothing planned. Ask the assistant for ideas of outings to add here.',
    emptyDay: 'Nothing that day.',
    booked: 'Booked',
    planned: 'Planned',
    toBook: 'To book',
    overlaps: 'Overlaps',
    allDay: 'All day',
    stay: (a, b) => `Stay from ${a} to ${b}`,
    trip: name => `Trip: ${name}`,
    mine: 'Personal',
    remove: 'Remove',
    confirmRemove: 'Confirm the removal',
    removed: title => `Removed: ${title}.`,
    attach: name => `Add to ${name}`,
    attached: (title, name) => `Added to the trip ${name}: ${title}.`,
    detach: 'Detach from the trip',
    detached: title => `Back in your calendar: ${title}.`,
    working: 'Saving…',
    more: n => `+${n}`,
    legendBooked: 'Booked',
    legendPlanned: 'Planned, not booked yet',
    openLink: 'Open the link',
    subscribe: 'Add to my calendar app (Google, Apple, Outlook)',
    subscribeAsk:
      'Give me the link to subscribe my calendar app (Google, Apple or Outlook) to my whole Akoste calendar: my activities and all my trips.',
    subscribeNote: 'One link gathers your activities and all your trips; it updates by itself.',
    asked: 'Asked in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
    kinds: {
      meal: 'Meal',
      walk: 'Walk',
      culture: 'Culture',
      nature: 'Nature',
      activity: 'Activity',
      shopping: 'Markets and shops',
      transport: 'Journey',
      other: 'Other',
      stage: 'Stage',
    },
  },
};

/** The mode, the day shown and the calendar as last read; the entry whose removal waits for a second gesture. */
type Shown = { mode: Mode; anchor: string; data: Agenda; confirm: string | null; busy: boolean };

/**
 * What the view shows, kept between the answers the host gives: a refresh keeps the mode and the day, and reads the answer
 * again; the first answer starts from the day asked, or today.
 */
let kept: Shown | null = null;

function MyCalendar({ data: answer, kit, refreshed }: ViewProps<Answer, Words>) {
  const { t, status } = kit;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const seen = useRef<Answer | null>(null);
  const locale = document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR';
  const fmt = (iso: string, options: Intl.DateTimeFormatOptions) => formatDay(iso, locale, options);
  const long = (iso: string) => longDay(iso, locale);
  const today = localToday();
  if (seen.current !== answer) {
    seen.current = answer;
    if (!kept || refreshed)
      kept = {
        mode: kept ? kept.mode : 'list',
        anchor: kept ? kept.anchor : kit.input.from || today,
        data: answer,
        confirm: null,
        busy: false,
      };
    else kept.data = answer;
  }
  const view = kept!;
  useEffect(() => {
    if (refreshed) status(t.refreshed!);
  }, [answer]);

  async function reload() {
    const { from, to } = rangeOf(view.mode, view.anchor);
    const read = await kit.call<Agenda>('get_my_calendar', to ? { from, to } : { from });
    if (read && Array.isArray(read.items)) view.data = read;
    redraw(0);
  }

  function move(step: number) {
    const { mode, anchor } = view;
    if (mode === 'day') view.anchor = addDays(anchor, step);
    else if (mode === 'week' || mode === 'list') view.anchor = addDays(anchor, 7 * step);
    else {
      const d = new Date(firstOfMonth(anchor) + 'T00:00:00Z');
      d.setUTCMonth(d.getUTCMonth() + step);
      view.anchor = d.toISOString().slice(0, 10);
    }
    void reload();
  }

  async function act(tool: string, args: Record<string, unknown>, done: string) {
    if (view.busy) return;
    view.busy = true;
    status(t.working);
    const outcome = await kit.command(tool, args);
    view.busy = false;
    view.confirm = null;
    if (outcome.refusal) return void status(`${t.refused}${t.colon}${outcome.refusal.error}`);
    await reload();
    status(done);
  }

  const on = (day: string) => itemsOn(view.data.items, day);

  return (
    <>
      <h1>{t.title}</h1>
      <div class="bar">
        <div class="modes" role="group">
          {(['list', 'day', 'week', 'month'] as const).map(mode => (
            <button
              type="button"
              data-mode={mode}
              aria-pressed={view.mode === mode ? 'true' : 'false'}
              onClick={() => {
                view.mode = mode;
                void reload();
              }}
            >
              {t.modes[mode]}
            </button>
          ))}
        </div>
        <div class="nav">
          <button type="button" data-nav="previous" aria-label={t.previous} onClick={() => move(-1)}>
            ‹
          </button>
          <strong data-heading="">{heading(view, fmt, long)}</strong>
          <button type="button" data-nav="next" aria-label={t.next} onClick={() => move(1)}>
            ›
          </button>
        </div>
        <button
          type="button"
          data-nav="today"
          onClick={() => {
            view.anchor = today;
            void reload();
          }}
        >
          {t.today}
        </button>
      </div>
      <p class="legend">
        <span>
          <span class="swatch" />
          {t.legendBooked}
        </span>
        <span>
          <span class="swatch planned" />
          {t.legendPlanned}
        </span>
      </p>
      <Body
        view={view}
        kit={kit}
        today={today}
        locale={locale}
        on={on}
        open={day => {
          view.mode = 'day';
          view.anchor = day;
          void reload();
        }}
        confirm={id => {
          view.confirm = id;
          redraw(0);
        }}
        act={act}
        fmt={fmt}
        long={long}
      />
      <p class="subscribe">
        <button
          type="button"
          data-subscribe=""
          onClick={async () => status((await kit.message(t.subscribeAsk)) ? t.asked : t.notAsked)}
        >
          {t.subscribe}
        </button>
        <span class="muted">{t.subscribeNote}</span>
      </p>
      <Toolbar />
    </>
  );
}

type Fmt = (iso: string, options: Intl.DateTimeFormatOptions) => string;

function heading({ mode, anchor }: Shown, fmt: Fmt, long: (iso: string) => string): string {
  if (mode === 'month') return fmt(anchor, { month: 'long', year: 'numeric' });
  if (mode === 'week')
    return `${fmt(monday(anchor), { day: 'numeric', month: 'short' })} – ${fmt(addDays(monday(anchor), 6), { day: 'numeric', month: 'short' })}`;
  return long(anchor);
}

interface BodyProps {
  view: Shown;
  kit: Kit<Answer, Words>;
  today: string;
  locale: string;
  on: (day: string) => AgendaItem[];
  open: (day: string) => void;
  confirm: (id: string) => void;
  act: (tool: string, args: Record<string, unknown>, done: string) => Promise<void>;
  fmt: Fmt;
  long: (iso: string) => string;
}

/** What the mode shows: the days with something on them, one day, a week, or a month whose days open. */
function Body(props: BodyProps) {
  const { view, kit, today, locale, on, open } = props;
  const { mode, anchor, data } = view;
  if (mode === 'list') {
    const days = [...new Set(data.items.map(i => (i.day < anchor && i.endDay ? anchor : i.day)))].sort();
    if (!days.length) return <p data-empty="">{kit.t.empty}</p>;
    return (
      <div class="days">
        {days.map(day => (
          <Day
            key={day}
            day={day}
            items={data.items.filter(i => i.day === day || (i.endDay && i.day < anchor && day === anchor))}
            {...props}
          />
        ))}
      </div>
    );
  }
  if (mode === 'day')
    return (
      <div class="days">
        <Day day={anchor} items={on(anchor)} {...props} />
      </div>
    );
  if (mode === 'week') {
    const start = monday(anchor);
    return (
      <div class="week">
        {[0, 1, 2, 3, 4, 5, 6].map(n => (
          <Day key={addDays(start, n)} day={addDays(start, n)} items={on(addDays(start, n))} {...props} />
        ))}
      </div>
    );
  }
  return <AgendaMonth class="month" anchor={anchor} items={data.items} open={open} locale={locale} now={today} />;
}

function Day({ day, items, ...props }: BodyProps & { day: string; items: AgendaItem[] }) {
  const { kit, today, long } = props;
  return (
    <section class={`day${day === today ? ' today' : ''}`} data-day={day} data-today={kit.t.todayTag}>
      <h2>{long(day)}</h2>
      {items.length ? (
        <ul class="items">
          {items.map(item => (
            <Item key={item.id} item={item} day={day} {...props} />
          ))}
        </ul>
      ) : (
        <p class="muted">{kit.t.emptyDay}</p>
      )}
    </section>
  );
}

/** A thing of the calendar, with the gestures its origin allows: one's own entry removed or attached, a visit detached. */
function Item({ item, day, view, kit, confirm, act, fmt }: BodyProps & { item: AgendaItem; day: string }) {
  const { t } = kit;
  const kind = agendaKindOf(item);
  const url = httpLink(item.url);
  const trips = (view.data.trips || []).filter(trip => trip.from <= item.day && item.day <= trip.to);
  const short = (iso: string) => fmt(iso, { day: 'numeric', month: 'short' });
  const when =
    item.origin === 'stage'
      ? day === item.day
        ? t.stay(short(item.day), short(item.endDay as string))
        : t.allDay
      : item.time
        ? `${item.time}${endOf(item)}`
        : t.allDay;
  const confirming = view.confirm === item.id;
  return (
    <AgendaItemCard
      item={item}
      when={when}
      kindLabel={t.kinds[kind]}
      bookedLabel={item.booked ? t.booked : item.reservation === 'needed' ? t.toBook : t.planned}
      overlapsLabel={t.overlaps}
      tripLabel={item.tripName ? t.trip(item.tripName) : t.mine}
      link={url ? { url, label: t.openLink } : null}
    >
      {item.origin === 'entry' ? (
        <>
          <button
            type="button"
            data-action="remove"
            onClick={() => {
              if (!confirming) return confirm(item.id);
              void act('remove_calendar_entry', { entryId: item.id }, t.removed(item.title));
            }}
          >
            {confirming ? t.confirmRemove : t.remove}
          </button>
          {trips.map(trip => (
            <button
              type="button"
              data-action="attach"
              data-trip={trip.id}
              onClick={() =>
                void act(
                  'attach_calendar_entry_to_trip',
                  { entryId: item.id, tripId: trip.id },
                  t.attached(item.title, trip.name),
                )
              }
            >
              {t.attach(trip.name)}
            </button>
          ))}
        </>
      ) : null}
      {item.origin === 'visit' ? (
        <button
          type="button"
          data-action="detach"
          onClick={() =>
            void act(
              'detach_calendar_entry_from_trip',
              { tripId: item.tripId, visitId: item.id },
              t.detached(item.title),
            )
          }
        >
          {t.detach}
        </button>
      ) : null}
    </AgendaItemCard>
  );
}

akosteView<Answer, Words>({
  appName: 'akoste-my-calendar',
  tool: () => 'show_my_calendar',
  texts: TEXTS,
  argsOf: (_answer, input) => ({ ...(input.from ? { from: input.from } : {}), ...(input.to ? { to: input.to } : {}) }),
  isAnswer: data => data && Array.isArray(data.items) && typeof data.today === 'string',
  View: MyCalendar,
});
