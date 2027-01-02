import { useEffect, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { StageGuide } from '@web/components/molecules/StageGuide';
import { Alert } from '@web/components/molecules/Alert';
import { NearDeckDialog, NearMenuDialog } from '@web/components/organisms/NearDeck';
import { hasArrival, TodayArrival } from '@web/components/organisms/TodayArrival';
import { TodayDue } from '@web/components/organisms/TodayDue';
import { TodayCardsDialog, TodayFinder, TodayFinderSheet, useFinderTitle } from '@web/components/organisms/TodayFinder';
import { TodayHero } from '@web/components/organisms/TodayHero';
import { skyNow } from '@web/components/molecules/TodayWeather';
import { TodayRibbon } from '@web/components/organisms/TodayRibbon';
import { EntryGuideDialog, TodayThread } from '@web/components/organisms/TodayThread';
import { guideActLabel, VisitGuidePlayer } from '@web/components/organisms/VisitGuide';
import { WanderHere } from '@web/components/molecules/WanderHere';
import { TodayProgram } from '@web/components/organisms/TodayProgram';
import { TripReview } from '@web/components/organisms/TripReview';
import { useTrip } from '@web/stores/trip';
import { TodayOutings } from '@web/components/organisms/TodayOutings';
import { TodayMemories } from '@web/components/organisms/TodayMemories';
import { TodayBudget, TodayMessages, TodayPassport, TodayTodo } from '@web/components/organisms/TodaySide';
import { TripNewForm } from '@web/components/organisms/TripNewForm';
import { useCommand } from '@web/hooks/useCommand';
import { useMedia } from '@web/hooks/useMedia';
import { useSignedInBackHere } from '@web/hooks/useSignedInBackHere';
import { lang, words } from '@web/lib/akoste';
import { httpLink, shortDay } from '@web/lib/agenda';
import { directions, pointOf, type Place } from '@web/lib/trip';
import {
  arrivalStage,
  comingTrips,
  dueFirst,
  focusStage,
  todoOf,
  type Trip,
  type TripNow,
  type TripSummary,
} from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { pageLink, useTravellerToday, type Tab } from '@web/stores/travellerToday';

const COPY = {
  fr: { title: 'Mon voyage' },
  en: { title: 'My trip' },
};

// « Souvenirs » took the place of « À faire » (ADR 244): the tasks are the head of the day's thread, their count the day's tab's.
const TABS: Tab[] = ['today', 'trip', 'memories', 'messages'];

/** What the page shows while it reads the trip: its cards, drawn as they will be, shimmering, and their words for a reader. */
function Loading({ label }: { label: string }) {
  const card = (lines: string[]) => (
    <div class="today-card skeleton-card" aria-hidden="true">
      <span class="skeleton skeleton-line big" style={{ width: '40%' }} />
      {lines.map((width, i) => (
        <span key={i} class="skeleton skeleton-line" style={{ width }} />
      ))}
    </div>
  );
  return (
    <div class="today-layout" role="status">
      <span class="sr-only">{label}</span>
      <div class="today-main">
        {card(['86%', '72%', '80%'])}
        {card(['92%', '70%'])}
      </div>
      <div class="today-side">{card(['78%', '60%'])}</div>
    </div>
  );
}

/**
 * With no trip, what there is to do today all the same: the entries of the person's own calendar for the day, by their hour. Each
 * opens as a trip's visit does, in place: its note, the way there, its page, and the calendar to change it (the owner, 1 January
 * 2027). Nothing planned, nothing said.
 */
function TodayEntries() {
  const W = todayWords();
  const entries = useTravellerToday(state => state.entries);
  const [opened, setOpened] = useState<string | null>(null);
  if (!entries.length) return null;
  const sorted = [...entries].sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return (
    <section class="today-card tt-entries" id="today-entries" aria-labelledby="today-entries-title">
      <h2 id="today-entries-title">{W.todayEntries}</h2>
      <ul>
        {sorted.map(e => (
          <li key={e.id} data-entry={e.id}>
            <button
              type="button"
              class="tt-entry-head"
              aria-expanded={opened === e.id}
              onClick={() => setOpened(opened === e.id ? null : e.id)}
            >
              <span class="tt-entry-time">{e.time ?? W.allDayShort}</span>
              <span class="tt-entry-text">
                <strong>{e.title}</strong>
                {e.place?.name && <small>{e.place.name}</small>}
              </span>
            </button>
            {opened === e.id && <EntryOpened entry={e} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EntryOpened({ entry: e }: { entry: ReturnType<typeof useTravellerToday.getState>['entries'][number] }) {
  const W = todayWords();
  const to = pointOf(e.place as Parameters<typeof pointOf>[0]);
  const page = httpLink(e.url);
  const [asking, setAsking] = useState(false);
  const guided = !!e.guide?.steps;
  return (
    <div class="tt-entry-body">
      {e.note && <p class="tt-entry-note">{e.note}</p>}
      {/* Its guide, played as a visit's, or asked of the traveller's assistant (ADR 243). */}
      {guided && <VisitGuidePlayer tripId={null} visitId={e.id} summary={e.guide!} place={e.place as Place | null} />}
      <p class="tt-actions">
        <button
          type="button"
          class={`pill-btn${guided ? '' : ' primary'}`}
          data-action="entry-guide"
          onClick={() => setAsking(true)}
        >
          {guideActLabel(guided)}
        </button>{' '}
        {to && (
          <a class="pill-btn" href={directions(null, to)} target="_blank" rel="noopener" data-route="">
            {W.route}
          </a>
        )}{' '}
        {page && (
          <a class="pill-btn" href={page} target="_blank" rel="noopener" data-entry-page="">
            {W.entryPage}
          </a>
        )}{' '}
        <a class="pill-btn" href={pageLink('calendar/', { at: e.id })} data-nav-keep data-edit-entry={e.id}>
          {W.editInCalendar}
        </a>
      </p>
      {asking && <EntryGuideDialog entry={e} onClose={() => setAsking(false)} />}
    </div>
  );
}

/** With no trip under way or to come: a new trip (TripNewForm, which opens it here), the search, and the trips gone by. */
function NoTrip({ auth, past }: { auth: string | null; past: boolean }) {
  const W = todayWords();
  return (
    <div class="tt-none">
      <div class="empty" id="no-trip">
        <h2>{W.noTrip.title}</h2>
        <p>{W.noTrip.text}</p>
        <p class="tt-actions">
          <a class="pill-btn primary" href={pageLink('search/')} data-nav-keep>
            {W.noTrip.search}
          </a>{' '}
          {past && (
            <a class="pill-btn" href={pageLink('trips/')} data-nav-keep>
              {W.noTrip.past}
            </a>
          )}
        </p>
      </div>
      <TodayEntries />
      <WanderHere />
      <TripNewForm auth={auth} copy={W.noTrip.form} />
    </div>
  );
}

/**
 * The end of « Aujourd'hui »: the trip after this one, to prepare on « Préparer » (trips/#<id>), else a new one to start there.
 */
function NextTrip({
  trips,
  trip,
  today,
  round = false,
}: {
  trips: TripSummary[];
  trip: Trip;
  today: string;
  round?: boolean;
}) {
  const W = todayWords();
  const locale = words().locale;
  const after = comingTrips(trips, today).find(t => t.id !== trip.id && t.from >= trip.from) ?? null;
  const href = after ? pageLink('trips/', {}, after.id) : pageLink('trips/');
  const label = after ? W.nextTrip.title : W.nextTrip.none;
  const name = after ? `${after.name} · ${shortDay(after.from, locale, false)}` : W.nextTrip.start;
  // On the day's path, the way out: a round step like the others.
  if (round)
    return (
      <a class="tt-step-head" id="next-trip" href={href} data-nav-keep>
        <span class="tt-step-dot" aria-hidden="true">
          <IconSvg path={after ? NEXT_TRIP_ICON : NEW_TRIP_ICON} />
        </span>
        <span class="tt-step-text">
          <small>{label}</small>
          <b>{name}</b>
        </span>
      </a>
    );
  // One line to touch: an icon, what it is and the trip (or a new one), an arrow.
  return (
    <a
      class="tt-next-trip"
      id="next-trip"
      href={after ? pageLink('trips/', {}, after.id) : pageLink('trips/')}
      data-nav-keep
    >
      <span class="tt-next-icon" aria-hidden="true">
        <IconSvg path={after ? NEXT_TRIP_ICON : NEW_TRIP_ICON} />
      </span>
      <span class="tt-next-text">
        <span class="tt-next-label">{after ? W.nextTrip.title : W.nextTrip.none}</span>
        <strong>{after ? `${after.name} · ${shortDay(after.from, locale, false)}` : W.nextTrip.start}</strong>
      </span>
      <span class="tt-next-go" aria-hidden="true">
        →
      </span>
    </a>
  );
}

/** A suitcase for the trip after this one; a plus for a new one. */
const NEXT_TRIP_ICON = 'M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 7h16v12H4zM4 12h16';
const NEW_TRIP_ICON = 'M12 5v14M5 12h14';

/** Each part its icon, drawn as the site's shortcuts are: the day, the trip's map, a list ticked, a conversation. */
const TAB_ICONS: Record<Tab, string> = {
  today:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  trip: 'M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6ZM9 4v14M15 6v14',
  memories:
    'M4 7.5A1.5 1.5 0 0 1 5.5 6h2.2l1.5-2h5.6l1.5 2h2.2A1.5 1.5 0 0 1 20 7.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5ZM12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
  messages:
    'M5 5h14a1.5 1.5 0 0 1 1.5 1.5V15a1.5 1.5 0 0 1-1.5 1.5h-8.5L6 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6.5A1.5 1.5 0 0 1 5 5Z',
};

/**
 * The four parts of the page on a phone (the day, the trip, the memories, the messages), one shown at a time; ← → move between them, as tabs do. Each tab is an icon, the one shown
 * with its name beside it, and a count a small badge; its whole name is its label.
 */
function Tabs({ todo, unread }: { todo: number; unread: number }) {
  const W = todayWords();
  const tab = useTravellerToday(state => state.tab);
  const go = (next: Tab) => {
    useTravellerToday.getState().setTab(next);
    window.scrollTo({ top: 0 });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = TABS.indexOf(tab);
    const next = e.key === 'ArrowRight' ? TABS[(at + 1) % 4] : e.key === 'ArrowLeft' ? TABS[(at + 3) % 4] : null;
    if (!next) return;
    e.preventDefault();
    go(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const label: Record<Tab, string> = {
    today: W.tabs.todayWith(todo),
    trip: W.tabs.trip,
    memories: W.tabs.memories,
    messages: W.tabs.messages(unread),
  };
  const name: Record<Tab, string> = {
    today: W.tabs.today,
    trip: W.tabs.trip,
    memories: W.tabs.memories,
    messages: W.tabs.messages(0),
  };
  const count: Record<Tab, number> = { today: todo, trip: 0, memories: 0, messages: unread };
  return (
    <div class="trip-tabs tt-tabs" role="tablist" aria-label={W.tabsLabel} onKeyDown={onKeyDown}>
      {TABS.map(each => (
        <button
          key={each}
          type="button"
          role="tab"
          id={`tab-${each}`}
          aria-selected={tab === each ? 'true' : 'false'}
          aria-controls={`panel-${each}`}
          tabIndex={tab === each ? 0 : -1}
          data-tab={each}
          aria-label={label[each]}
          onClick={() => go(each)}
        >
          <span class="tt-tab-icon">
            <IconSvg path={TAB_ICONS[each]} />
            {count[each] > 0 && (
              <span class="tt-tab-count" aria-hidden="true">
                {count[each]}
              </span>
            )}
          </span>
          <span class="tt-tab-name" aria-hidden="true">
            {name[each]}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The dashboard of one trip: the finder at the top and two columns on a computer; four parts and the sheet on a phone. */
function Dashboard({ trips, trip, now, phone }: { trips: TripSummary[]; trip: Trip; now: TripNow; phone: boolean }) {
  const W = todayWords();
  // The whole page takes the light of the moment where the trip is (its dawn, day, dusk or night, greyed under clouds or rain).
  const sky = skyNow(now);
  useEffect(() => {
    const body = document.body;
    if (sky) {
      body.dataset.daypart = sky.daypart;
      body.dataset.skyMood = sky.mood;
    }
    return () => {
      delete body.dataset.daypart;
      delete body.dataset.skyMood;
    };
  }, [sky?.daypart, sky?.mood]);
  const bookings = useTravellerToday(state => state.bookings);
  const conversations = useTravellerToday(state => state.conversations);
  const listings = useTravellerToday(state => state.listings);
  const tab = useTravellerToday(state => state.tab);
  const titleOf = (listingId: string) =>
    listings[listingId]?.title ??
    trip.stages.find(s => s.booking?.listingId === listingId)?.booking?.listingTitle ??
    W.aPlace;
  const items = todoOf({ bookings, today: now.today, titleOf, problems: now.problems, trip, conversations });
  const due = dueFirst(items, trip);
  const focus = focusStage(trip, now);
  const arrival = arrivalStage(trip, now);
  const unread = conversations.reduce((sum, c) => sum + Number(c.unread || 0), 0);
  if (phone)
    return (
      <>
        <Tabs todo={items.length} unread={unread} />
        <section id="panel-today" class="tt-panel" role="tabpanel" aria-labelledby="tab-today" hidden={tab !== 'today'}>
          <TodayHero trip={trip} now={now} compact />
          {focus && <StageGuide place={focus.place.name} guide={focus.guide} />}
          <TodayThread
            trip={trip}
            now={now}
            due={due}
            tasks={items}
            arrival={arrival}
            focus={focus}
            sky={<TodayRibbon trip={trip} now={now} />}
            dueCard={<TodayDue item={due} trip={trip} />}
            arrivalCard={hasArrival(arrival, bookings) ? <TodayArrival stage={arrival} now={now} /> : null}
            outingsCard={<TodayOutings stage={focus} trip={trip} now={now} />}
            reviewCard={now.today >= trip.to ? <TodayReview trip={trip} today={now.today} /> : null}
            end={<NextTrip trips={trips} trip={trip} today={now.today} round />}
            hasNextTrip={comingTrips(trips, now.today).some(t => t.id !== trip.id && t.from >= trip.from)}
          />
        </section>
        <section id="panel-trip" class="tt-panel" role="tabpanel" aria-labelledby="tab-trip" hidden={tab !== 'trip'}>
          <TodayHero trip={trip} now={now} />
          <TodayBudget trip={trip} bookings={bookings} />
          <TodayPassport />
        </section>
        <section
          id="panel-memories"
          class="tt-panel"
          role="tabpanel"
          aria-labelledby="tab-memories"
          hidden={tab !== 'memories'}
        >
          {tab === 'memories' && <TodayMemories trip={trip} now={now} />}
        </section>
        <section
          id="panel-messages"
          class="tt-panel"
          role="tabpanel"
          aria-labelledby="tab-messages"
          hidden={tab !== 'messages'}
        >
          <TodayMessages trip={trip} titleOf={titleOf} />
        </section>
        <TodayFinderSheet trip={trip} now={now} /> <TodayCardsDialog />
      </>
    );
  return (
    <>
      <section class="today-card tt-adder" id="add" aria-labelledby="add-title">
        <div class="tt-add-head">
          <h2 id="add-title">
            <FinderTitle trip={trip} now={now} />
          </h2>
        </div>
        <TodayFinder trip={trip} now={now} inline /> <TodayCardsDialog />
      </section>
      <div class="today-layout">
        <div class="today-main">
          <TodayHero trip={trip} now={now} />
          {focus && <StageGuide place={focus.place.name} guide={focus.guide} />}
          <TodayRibbon trip={trip} now={now} />
          <TodayDue item={due} trip={trip} />
          <TodayProgram trip={trip} now={now} stage={focus} />
          <TodayArrival stage={arrival} now={now} />
          <TodayOutings stage={focus} trip={trip} now={now} />
          {/* Before the trip, or once it is over, wandering where the traveller is now. */}
          {(now.today < trip.from || now.today > trip.to) && <WanderHere />}
          <NextTrip trips={trips} trip={trip} today={now.today} />
        </div>
        <div class="today-side">
          <TodayTodo items={items} trip={trip} now={now} />
          <TodayMessages trip={trip} titleOf={titleOf} />
          <TodayMemories trip={trip} now={now} />
          <TodayBudget trip={trip} bookings={bookings} />
          <TodayPassport />
        </div>
      </div>
    </>
  );
}

/**
 * The traveller's dashboard, « Mon voyage » (today/): what to know or do now for the trip under way, else the next one — add to it
 * (what Akoste finds around a stage, a link found elsewhere), the trip at a glance, what is due first, the arrival at the next
 * stay, the things to do there, then what is left to do, the unread messages, the budget and the passport. The API answers all of
 * it (GET /trips/mine, /trips/{id}, /trips/{id}/now, /bookings/mine, /conversations/mine, /accounts/me/passport and what follows
 * them); the page invents nothing, and a part with nothing to say is left out. Signed out, the person signs in and comes back.
 */
export default function TodayPage() {
  const copy = COPY[lang()];
  const W = todayWords();
  const auth = useSignedInBackHere('../login/');
  const command = useCommand();
  const phone = useMedia('(max-width: 760px)');
  const read = useTravellerToday(state => state.read);
  useEffect(() => {
    if (!auth) return;
    useTravellerToday.getState().setup(auth, command);
    // The trip shown is the one the address names (#<id>: another trip chosen, a trip just made), else the current or the next.
    const route = () => void useTravellerToday.getState().load(decodeURIComponent(location.hash.slice(1)) || null);
    window.addEventListener('hashchange', route);
    route();
    return () => window.removeEventListener('hashchange', route);
  }, [auth, command]);
  return (
    <div class="account-col wide tt-page">
      <Alert />
      <section id="today" aria-busy={read.kind === 'loading'}>
        {/* The trip itself is the heading one sees; « Mon voyage » stays for whoever reads the page aloud. */}
        <h1 class="sr-only">{copy.title}</h1>
        {auth && read.kind === 'loading' && <Loading label={W.loading} />}
        {read.kind === 'failed' && <p class="today-none">{W.failed}</p>}
        {read.kind === 'none' && <NoTrip auth={auth} past={read.past} />}
        {read.kind === 'read' && <Dashboard trips={read.trips} trip={read.trip} now={read.now} phone={phone} />}
      </section>
      <NearMenuDialog />
      <NearDeckDialog />
    </div>
  );
}

/** « Ajouter à … », named for the stage the finder adds to. */
function FinderTitle({ trip, now }: { trip: Trip; now: TripNow }) {
  return <>{useFinderTitle(trip, now)}</>;
}

/** The trip's review on the day's line: the trip read whole (its reviews, its link), and who is signed in. */
function TodayReview({ trip, today }: { trip: Trip; today: string }) {
  const whole = useTrip(state => (state.trip?.id === trip.id ? state.trip : null));
  const me = useTravellerToday(state => state.me);
  return whole ? <TripReview trip={whole} me={me} today={today} /> : null;
}
