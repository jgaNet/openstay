import { create } from 'zustand';

import type { useCommand } from '@web/hooks/useCommand';
import { S, words } from '@web/lib/akoste';
import { locate } from '@web/lib/akosteMap';
import { daysOf, housed, located, type Place, type Stage, type Suggestion, type Trip } from '@web/lib/trip';
import { daysOfEvent } from '@web/components/molecules/TimeChoice';
import { useAlert } from '@web/stores/alert';

/** A card of a stage's pack (ADR 189): an event, a place to visit, or a visit a member or an assistant proposed. */
export type DeckCardData = {
  id: string;
  suggestion?: Suggestion;
  title: string;
  kind?: string;
  day?: string | null;
  days?: { day: string; opens: string | null; closes: string | null }[];
  time?: string | null;
  endTime?: string | null;
  firstDay?: string | null;
  lastDay?: string | null;
  place?: Place | null;
  summary?: string | null;
  reason?: string | null;
  proposedBy?: string;
  url?: string | null;
  imageUrl?: string | null;
  imageCredit?: { author?: string | null; licence?: string | null; page?: string | null } | null;
  publisher?: string | null;
  distanceKm?: number | null;
  hoursKnown?: boolean;
  /** Started today and not over yet; the weather of its day; out of doors under rain (the storm fresh-proposals). */
  underway?: boolean;
  weather?: { sky: string; minC: number; maxC: number; rainChance: number | null } | null;
  wet?: boolean;
};

export type Pack = 'events' | 'sights';
export const PACKS: Pack[] = ['events', 'sights'];

/** The deck open on a stage: its cards, the one shown, how many were kept, whether a visit proposed was passed. */
export type Deck = {
  serial: number;
  stageId: string;
  pack: Pack;
  cards: DeckCardData[];
  at: number;
  kept: number;
  passed: boolean;
  busy: boolean;
  source: { name: string; licence: string; url?: string } | null;
  failure: string | null;
  /** Only the tables, or everything but them, as the deck was opened for. */
  only?: 'meals' | 'noMeals';
  /** What it asked beyond its first look: what was passed proposed again, every circle three times as wide. */
  asked: DeckAsk;
};

export type DeckAsk = { again?: boolean; wider?: boolean };

/** What a stage's deck box says while there is no deck in it: its cards being looked for, or why there are none. */
export type DeckBox = { kind: 'loading' | 'error'; text: string };

type Command = ReturnType<typeof useCommand>;

export type TripTab = 'route' | 'days' | 'map';
export type AddSheet = { day: string | null; stageId: string | null; mode: 'menu' | 'write' | 'stage' };

type TripState = {
  auth: string | null;
  command: Command | null;
  me: string | null;
  /** The city of the signed-in traveller's passport, found on the map when it can be: where they set out from and go back to
   * until they say otherwise (the storm journey-ends). Undefined until read. */
  home: Place | null | undefined;
  one: { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'read' } | null;
  trip: Trip | null;
  boxes: Record<string, DeckBox>;
  deck: Deck | null;
  /** The trip just made on this page: its first stage is asked for at once. */
  fresh: string | null;
  /** The stages whose homes are shown in the trip; on a trip opened, the first stage with nowhere to sleep. */
  staysOpen: Record<string, boolean>;
  /** The part of the trip shown: its stages, its days, its map. */
  tab: TripTab;
  /** The sheet of what to add, open on a day (or the whole trip), at its first choices or at one of them. */
  sheet: AddSheet | null;
  /** The group and the settings, shown under the trip's title. */
  groupOpen: boolean;
  /** The invitation link asked for: focused once the group is shown. */
  inviteAsked: boolean;
  setTab(tab: TripTab): void;
  openSheet(sheet: AddSheet): void;
  closeSheet(): void;
  setup(auth: string, command: Command): void;
  whoAmI(): Promise<string | null>;
  readHome(): Promise<void>;
  open(id: string): Promise<void>;
  /** A visit marked done, or not done again: shown at once, put back as it was if Akoste refuses. */
  markDone(visitId: string, done: boolean): Promise<boolean>;
  /** The trip read again, then a message said in the alert box. */
  reread(message?: string | null): Promise<void>;
  waitingFor(stageId: string, pack: Pack): Suggestion[];
  /** `meals`: only the tables (« Restos »); `noMeals`: the places to see without them (« Visites » beside « Restos »). */
  openDeck(stageId: string, pack: Pack, only?: 'meals' | 'noMeals', ask?: DeckAsk): Promise<void>;
  /** A deck opened from the sheet of what to add: the sheet closed, the deck opened in its window. */
  showDeck(stageId: string, pack: Pack): Promise<void>;
  closeDeck(reload: boolean): void;
  /** The deck's window closed, whatever it showed: the deck, still loading, or why it could not be read. */
  dismissDeck(): void;
  /** A stage's homes shown or hidden; shown from elsewhere on the page, its stage brought into view. */
  toggleStays(stageId: string): void;
  showStays(stageId: string): void;
  patchDeck(serial: number, patch: Partial<Deck>): void;
};

const toLoginAgain = () => {
  location.href = '../login/' + S().keep;
};

let serials = 0;

/**
 * The trip page's state (the site's former trips.js): the trip open (#<id>) and who reads it, and the deck of things to do open on one of its
 * stages; what the parts of the page share. The list of trips is its own component's.
 */
export const useTrip = create<TripState>((set, get) => ({
  auth: null,
  command: null,
  me: null,
  home: undefined,
  one: null,
  trip: null,
  boxes: {},
  deck: null,
  fresh: null,
  staysOpen: {},
  tab: 'route',
  sheet: null,
  groupOpen: false,
  inviteAsked: false,

  setTab: tab => set({ tab }),
  openSheet: sheet => set({ sheet }),
  closeSheet: () => set({ sheet: null }),

  setup: (auth, command) => set({ auth, command }),

  async whoAmI() {
    const { me, auth } = get();
    if (me) return me;
    const { status, data } = await S()
      .call<{ id: string }>('/accounts/me', { auth })
      .catch(() => ({ status: 0, data: null }));
    if (status === 200 && data) set({ me: data.id });
    return get().me;
  },

  async readHome() {
    if (get().home !== undefined) return;
    set({ home: null });
    const { status, data } = await S()
      .call<{ city?: string }>('/accounts/me/passport', { auth: get().auth })
      .catch(() => ({ status: 0, data: null }));
    const city = status === 200 && data && typeof data.city === 'string' ? data.city.trim() : '';
    if (!city) return;
    set({ home: { name: city, lat: null, lng: null } });
    // Its point is looked for after, without holding the trip's page.
    void locate(city).then(at => at && set({ home: { name: city, lat: at.latitude, lng: at.longitude } }));
  },

  async open(id) {
    const T = words();
    // The trip read again stays on the page while it is read: what is open in it (a visit, a stage's « ⋯ ») stays open.
    const again = get().trip?.id === id && get().one?.kind === 'read';
    set({ ...(again ? {} : { one: { kind: 'loading' as const } }), boxes: {}, deck: null });
    const [{ status, data }] = await Promise.all([
      S()
        .call<Trip>('/trips/' + encodeURIComponent(id), { auth: get().auth })
        .catch(() => ({ status: 0, data: null })),
      get().whoAmI(),
      get().readHome(),
    ]);
    if (status === 401) return toLoginAgain();
    if (status === 403 || status === 404)
      return set({ one: { kind: 'error', message: status === 403 ? T.notMember : T.notFound } });
    if (status !== 200 || !data) return set({ one: { kind: 'error', message: T.network } });
    document.title = T.titleOne.replace('{name}', data.name);
    // Another trip opened: the first stage with nowhere to sleep shows its homes at once; the trip read again keeps what is open.
    const first = get().trip?.id === data.id ? null : data.stages.find(s => !housed(s));
    set(state => ({
      trip: data,
      one: { kind: 'read' },
      staysOpen: state.trip?.id === data.id ? state.staysOpen : first ? { [first.id]: true } : {},
      ...(state.trip?.id === data.id ? {} : { tab: 'route' as TripTab, sheet: null, groupOpen: false }),
    }));
  },

  async markDone(visitId, done) {
    const { trip, command, auth } = get();
    if (!trip || !command) return false;
    const mark = (to: boolean) =>
      set(state =>
        state.trip?.id === trip.id
          ? { trip: { ...state.trip, visits: state.trip.visits.map(v => (v.id === visitId ? { ...v, done: to } : v)) } }
          : {},
      );
    mark(done);
    const answered = await command(`/trips/${encodeURIComponent(trip.id)}/visits/${encodeURIComponent(visitId)}/done`, {
      method: 'PUT',
      body: { done },
      auth,
    });
    if (!answered) mark(!done);
    return Boolean(answered);
  },

  async reread(message) {
    const trip = get().trip;
    if (!trip) return;
    await get().open(trip.id);
    if (message) useAlert.getState().show('ok', message);
  },

  waitingFor(stageId, pack) {
    return (get().trip?.suggestions || []).filter(
      s => s.stageId === stageId && (pack === 'events' ? s.day !== null : s.day === null),
    );
  },

  // Two packs per stage. The outings: the visits proposed to the group with a day, then the events DATAtourisme knows around the
  // stage's place on its days (GET /trips/{id}/stages/{stageId}/events). The places to visit: the visits proposed with no day,
  // then the sights and tables around it (GET …/sights), each on a day of the stay it is open, the first free one chosen.
  async openDeck(stageId, pack, only, ask = {}) {
    const T = words();
    const trip = get().trip;
    const stage = trip?.stages.find(s => s.id === stageId);
    if (!trip || !stage) return;
    const deck = get().deck;
    if (deck) get().closeDeck(deck.stageId !== stageId);
    set(state => ({
      boxes: {
        ...state.boxes,
        [stageId]: { kind: 'loading', text: pack === 'events' ? T.deckLoading : T.sightsLoading },
      },
    }));
    const proposals = get()
      .waitingFor(stageId, pack)
      .map(s => proposalCard(trip, s, stage));
    const lang = T.locale.startsWith('fr') ? 'fr' : 'en';
    const { status, data } = located(stage.place)
      ? await S()
          .call<any>(
            `/trips/${encodeURIComponent(trip.id)}/stages/${encodeURIComponent(stageId)}/${pack}?lang=${lang}` +
              (ask.again ? '&again=true' : '') +
              (ask.wider ? '&wider=true' : ''),
            {
              auth: get().auth,
            },
          )
          .catch(() => ({ status: 0, data: null }))
      : { status: 400, data: { error: 'StageNotLocated' } };
    if (status === 401) return toLoginAgain();
    const failure: string | null =
      status === 200 && data
        ? null
        : (data && data.error && (T.eventErrors[data.error] || T.errors?.[data.error])) || T.network;
    if (failure && !proposals.length) {
      set(state => ({ boxes: { ...state.boxes, [stageId]: { kind: 'error', text: failure } } }));
      return;
    }
    const found: DeckCardData[] = failure
      ? []
      : pack === 'events'
        ? data.events.map((event: any) => ({ ...event, days: daysOfEvent(event) }))
        : data.sights.map((sight: any) => ({ ...sight, days: sight.openDays }));
    set(state => {
      const boxes = { ...state.boxes };
      delete boxes[stageId];
      return {
        boxes,
        deck: {
          serial: ++serials,
          stageId,
          pack,
          cards: [...proposals, ...found].filter(card => !only || (only === 'meals') === (card.kind === 'meal')),
          at: 0,
          kept: 0,
          passed: false,
          busy: false,
          source: failure ? null : data.source,
          failure,
          only,
          asked: ask,
        },
      };
    });
  },

  toggleStays(stageId) {
    set(state => ({ staysOpen: { ...state.staysOpen, [stageId]: !state.staysOpen[stageId] } }));
  },

  showStays(stageId) {
    set(state => ({ tab: 'route', sheet: null, staysOpen: { ...state.staysOpen, [stageId]: true } }));
    setTimeout(() =>
      document
        .querySelector(`[data-stage="${CSS.escape(stageId)}"]`)
        ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
    );
  },

  async showDeck(stageId, pack) {
    // A deck opens in a window of its own, over the page: the sheet of what to add closes first.
    set({ sheet: null });
    await get().openDeck(stageId, pack);
  },

  dismissDeck() {
    get().closeDeck(true);
    set({ boxes: {} });
  },

  closeDeck(reload) {
    const deck = get().deck;
    if (!deck) return;
    const { kept, passed } = deck;
    set({ deck: null });
    // What was kept goes to the plan; a visit proposed and passed leaves the trip: the page is read again for both.
    if (reload && (kept || passed)) {
      const T = words();
      const trip = get().trip;
      if (trip)
        void get()
          .open(trip.id)
          .then(() => {
            if (kept) useAlert.getState().show('ok', (kept > 1 ? T.keptCount[1] : T.keptCount[0]).replace('{n}', kept));
          });
    }
  },

  patchDeck(serial, patch) {
    const deck = get().deck;
    if (deck && deck.serial === serial) set({ deck: { ...deck, ...patch } });
  },
}));

/** A visit proposed, as a card: who proposed it and why, and a day to choose when it has none. */
function proposalCard(trip: Trip, suggestion: Suggestion, stage: Stage): DeckCardData {
  const T = words();
  const member = trip.members.find(m => m.accountId === suggestion.suggestedBy);
  const days = suggestion.day ? [] : daysOf(stage.checkIn, stage.checkOut);
  const planned = new Set(trip.visits.map(v => v.day));
  return {
    id: suggestion.id,
    suggestion,
    title: suggestion.title,
    kind: suggestion.kind,
    day: suggestion.day || days.find(d => !planned.has(d)) || stage.checkIn,
    days: days.map(d => ({ day: d, opens: null, closes: null })),
    time: suggestion.time,
    place: suggestion.place,
    summary: suggestion.note,
    reason: suggestion.reason,
    proposedBy: suggestion.assistant
      ? T.suggestedByAssistant.replace('{name}', suggestion.assistant)
      : T.suggestedByMember.replace('{name}', (member && member.name) || T.someone),
    url: suggestion.url,
    distanceKm: null,
  };
}
