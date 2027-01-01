import { create } from 'zustand';

import { windowOf } from '@web/components/molecules/TimeChoice';
import type { useCommand } from '@web/hooks/useCommand';
import { loginBackHere } from '@web/hooks/useSignedInBackHere';
import { httpLink, isAgendaKind, today, type AgendaItem } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import {
  arrivalStage,
  dayFor,
  focusStage,
  nextLeg,
  pickTrip,
  type Conversation,
  type MyBooking,
  type Stage,
  type Trip,
  type TripNow,
  type TripSummary,
} from '@web/lib/travellerToday';
import { useSession } from '@web/stores/session';

type Command = ReturnType<typeof useCommand>;

/** A thing to do found around a stage (GET /trips/{id}/stages/{stageId}/events or …/sights), as the dashboard proposes it. */
export type Thing = {
  id: string;
  pack: 'events' | 'sights';
  title: string;
  kind?: string;
  summary?: string | null;
  day?: string | null;
  time?: string | null;
  endTime?: string | null;
  days?: string[];
  openDays?: { day: string; opens: string | null; closes: string | null }[];
  place?: { name: string; lat: number; lng: number } | null;
  distanceKm?: number | null;
  url?: string | null;
};
export type Source = { name: string; licence: string; url?: string };
/** What was found around a stage: still looked for, why there is nothing, or the things and their source to credit. */
export type Pack = { kind: 'loading' } | { kind: 'error'; text: string } | { kind: 'read'; things: Thing[]; source: Source | null }; // prettier-ignore

export type Listing = { title: string; city?: string; location?: { latitude: number; longitude: number } | null };
export type Instructions = {
  arrivesAt: string;
  timeZone: string;
  instructions: string | null;
  localTips?: string | null;
  confirmable?: boolean;
};
/** The arrival instructions of the stay told: not read, refused before the day before the arrival, or read. */
export type Arrival = { kind: 'none' } | { kind: 'notYet' } | { kind: 'read'; a: Instructions };
export type Leg = {
  from: Stage;
  to: Stage;
  km: number | null;
  minutes: number | null;
  mode: string;
  estimated: boolean;
};

export type Tab = 'today' | 'trip' | 'memories' | 'messages';
export type Scope = 'all' | 'events' | 'sights' | 'meals' | 'stays' | 'link';
export type Finder = {
  stageId: string | null;
  scope: Scope;
  query: string;
  /** Searching what Akoste proposes, or writing a thing of one's own (a link found elsewhere, a name). */
  mode: 'search' | 'write';
  draft: { title: string; url: string };
  /** What was just added from here, by thing, with its day: its button says so. */
  added: Record<string, string>;
  said: string | null;
};

type Read =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'none'; past: boolean }
  | { kind: 'read'; trips: TripSummary[]; trip: Trip; now: TripNow };

type TodayState = {
  auth: string | null;
  command: Command | null;
  read: Read;
  /** The signed-in traveller's account, to find their own start place among the trip's members. */
  me: string | null;
  /** The city of the traveller's passport: where they set out from until they say otherwise (the storm journey-ends). */
  home: string | null;
  bookings: MyBooking[];
  conversations: Conversation[];
  listings: Record<string, Listing>;
  /** The traveller's own calendar entries of the day (GET /agenda): what they kept with or without a trip, shown on its path. */
  entries: AgendaItem[];
  stamps: number | null;
  arrival: Arrival;
  leg: Leg | null;
  packs: Record<string, Pack>;
  tab: Tab;
  sheet: boolean;
  finder: Finder;
  setup(auth: string, command: Command): void;
  load(id?: string | null): Promise<void>;
  /** The trip, its day and the bookings read again, what is shown staying on the page while they are. */
  reread(): Promise<void>;
  /** The day's calendar entries read again: after one is kept from the cards around the traveller. */
  readEntries(): Promise<void>;
  loadPack(stageId: string): Promise<void>;
  setTab(tab: Tab): void;
  openSheet(patch?: Partial<Finder>): void;
  closeSheet(): void;
  setFinder(patch: Partial<Finder>): void;
  /** A thing found added to the trip, on its day (POST /trips/{id}/visits): answered whether it was. */
  add(thing: Thing, stage: Stage): Promise<boolean>;
  /** A thing of one's own added: a name, a day, a time, a link kept as it is (Akoste never opens it). */
  write(visit: { title: string; day: string; time: string | null; url: string | null }): Promise<boolean>;
};

const EMPTY_FINDER: Finder = {
  stageId: null,
  scope: 'all',
  query: '',
  mode: 'search',
  draft: { title: '', url: '' },
  added: {},
  said: null,
};

const toLogin = () => {
  useSession.getState().signOut(false);
  location.href = loginBackHere('../login/');
};

const list = <T>(answer: { status: number; data: unknown }): T[] =>
  answer.status === 200 && Array.isArray(answer.data) ? (answer.data as T[]) : [];

let reads = 0;

/**
 * The traveller's dashboard (today/), what its parts share: the trip it is about — the one under way, else the next, or the one the
 * address names (#<id>) — with Akoste's day for it (GET /trips/{id}/now), the traveller's bookings, unread conversations and
 * passport, the places their bookings are at, the arrival told, the next journey, the things to do found around each stage, the
 * part shown on a phone and the sheet of what to add.
 */
export const useTravellerToday = create<TodayState>((set, get) => {
  const call = <T>(path: string) =>
    S()
      .call<T>(path, { auth: get().auth })
      .catch(() => ({ status: 0, data: null }) as { status: number; data: T | null });

  /** The places of the traveller's bookings and conversations, by listing (GET /listings/{id}), for their titles and points. */
  async function readListings(ids: string[]) {
    const known = get().listings;
    const asked = [...new Set(ids)].filter(id => id && !known[id]).slice(0, 12);
    const read = await Promise.all(asked.map(id => call<Listing>('/listings/' + encodeURIComponent(id))));
    const found: Record<string, Listing> = {};
    read.forEach((answer, i) => {
      if (answer.status === 200 && answer.data) found[asked[i]] = answer.data;
    });
    if (Object.keys(found).length) set(state => ({ listings: { ...state.listings, ...found } }));
  }

  /** What follows the trip once it is read: the arrival told, the next journey, the things to do at the stage it is about. */
  async function around(trip: Trip, now: TripNow, serial: number) {
    const stage = arrivalStage(trip, now);
    const mine = stage?.booking ? get().bookings.find(b => b.id === stage.booking!.id) : undefined;
    const arrival: Promise<Arrival> =
      mine && mine.status === 'confirmed'
        ? S()
            .callKept<Instructions>(`/bookings/${encodeURIComponent(mine.id)}/arrival-instructions`, {
              auth: get().auth,
            })
            .then(
              r =>
                r.status === 200 && r.data
                  ? ({ kind: 'read', a: r.data } as Arrival)
                  : r.status === 403
                    ? ({ kind: 'notYet' } as Arrival)
                    : ({ kind: 'none' } as Arrival),
              () => ({ kind: 'none' }) as Arrival,
            )
        : Promise.resolve({ kind: 'none' } as Arrival);
    const pair = nextLeg(trip, now);
    const located = (s: Stage) => Number.isFinite(s.place.lat) && Number.isFinite(s.place.lng);
    const leg: Promise<Leg | null> =
      pair && located(pair.from) && located(pair.to)
        ? call<{ legs: { distanceKm: number | null; minutes: number | null; mode: string; estimated: boolean }[] }>(
            `/travel-legs?points=${encodeURIComponent(`${pair.from.place.lat},${pair.from.place.lng};${pair.to.place.lat},${pair.to.place.lng}`)}&mode=driving`, // prettier-ignore
          ).then(r => {
            const first = r.status === 200 && r.data && r.data.legs[0];
            return first ? { ...pair, km: first.distanceKm, minutes: first.minutes, mode: first.mode, estimated: first.estimated } : null; // prettier-ignore
          })
        : Promise.resolve(null);
    const focus = focusStage(trip, now);
    if (focus) void get().loadPack(focus.id);
    const ids = [
      ...get()
        .bookings.filter(b => b.status === 'requested' || b.status === 'confirmed')
        .map(b => b.listingId),
      ...get().conversations.map(c => c.listingId),
    ];
    const [arrived, journey] = await Promise.all([arrival, leg, readListings(ids)]);
    if (serial === reads) set({ arrival: arrived, leg: journey });
  }

  async function readMine() {
    const [bookings, conversations, passport] = await Promise.all([
      call<MyBooking[]>('/bookings/mine'),
      call<Conversation[]>('/conversations/mine'),
      call<{ stamps?: unknown[]; city?: string }>('/accounts/me/passport'),
    ]);
    set({
      bookings: list<MyBooking>(bookings),
      conversations: list<Conversation>(conversations).filter(c => Number(c.unread) > 0),
      stamps: passport.status === 200 && passport.data && Array.isArray(passport.data.stamps) ? passport.data.stamps.length : null, // prettier-ignore
      home: passport.status === 200 && passport.data && typeof passport.data.city === 'string' && passport.data.city.trim() ? passport.data.city.trim() : null, // prettier-ignore
    });
  }

  return {
    auth: null,
    command: null,
    read: { kind: 'loading' },
    me: null,
    home: null,
    bookings: [],
    conversations: [],
    listings: {},
    entries: [],
    stamps: null,
    arrival: { kind: 'none' },
    leg: null,
    packs: {},
    tab: 'today',
    sheet: false,
    finder: EMPTY_FINDER,

    setup: (auth, command) => set({ auth, command }),

    async load(id) {
      const serial = ++reads;
      const again = get().read.kind === 'read';
      if (!again) set({ read: { kind: 'loading' } });
      const [trips, account] = await Promise.all([
        call<TripSummary[]>('/trips/mine'),
        call<{ id: string }>('/accounts/me'),
        readMine(),
      ]);
      if (serial !== reads) return;
      if (account.status === 200 && account.data) set({ me: account.data.id });
      if (trips.status === 401) return toLogin();
      if (trips.status !== 200 || !Array.isArray(trips.data)) return set({ read: { kind: 'failed' } });
      const all = trips.data;
      if (!all.length) {
        set({ read: { kind: 'none', past: false } });
        return void (await get().readEntries());
      }
      // Akoste's day, read with the trip asked for, else with the one that ends last: the one least likely to be over.
      const asked = all.find(t => t.id === id) ?? null;
      const first = asked ?? [...all].sort((a, b) => b.to.localeCompare(a.to))[0];
      const firstNow = await call<TripNow>(`/trips/${encodeURIComponent(first.id)}/now`);
      if (serial !== reads) return;
      if (firstNow.status === 401) return toLogin();
      if (firstNow.status !== 200 || !firstNow.data) return set({ read: { kind: 'failed' } });
      const chosen = asked ?? pickTrip(all, firstNow.data.today);
      if (!chosen) {
        set({ read: { kind: 'none', past: true } });
        return void (await get().readEntries());
      }
      const [trip, now] = await Promise.all([
        call<Trip>(`/trips/${encodeURIComponent(chosen.id)}`),
        chosen.id === first.id ? firstNow : call<TripNow>(`/trips/${encodeURIComponent(chosen.id)}/now`),
      ]);
      if (serial !== reads) return;
      if (trip.status !== 200 || !trip.data || now.status !== 200 || !now.data)
        return set({ read: { kind: 'failed' } });
      const other = get().read.kind === 'read' && (get().read as { trip: Trip }).trip.id !== trip.data.id;
      set({
        read: { kind: 'read', trips: all, trip: trip.data, now: now.data },
        ...(other || !again ? { arrival: { kind: 'none' as const }, leg: null, packs: {}, finder: EMPTY_FINDER } : {}),
      });
      document.title = `${trip.data.name} · ${String(document.title).split(' · ').pop()}`;
      await Promise.all([around(trip.data, now.data, serial), get().readEntries()]);
    },

    async readEntries() {
      const read = get().read;
      if (read.kind !== 'read' && read.kind !== 'none') return;
      // With no trip, the person's own today, as the calendar page says it.
      const day = read.kind === 'read' ? read.now.today : today();
      const tripId = read.kind === 'read' ? read.trip.id : null;
      const answer = await call<{ items?: AgendaItem[] }>(`/agenda?from=${day}&to=${day}`);
      if (answer.status !== 200 || !answer.data || !Array.isArray(answer.data.items)) return;
      // The entries alone: the trip's visits and stages are already on the path, read from the trip itself.
      set({
        entries: answer.data.items.filter(
          i => i.origin === 'entry' && (!tripId || i.tripId !== tripId) && i.day <= day && (i.endDay ?? i.day) >= day,
        ),
      });
    },

    async reread() {
      void get().readEntries();
      const read = get().read;
      if (read.kind !== 'read') return;
      const id = read.trip.id;
      const [trip, now] = await Promise.all([
        call<Trip>(`/trips/${encodeURIComponent(id)}`),
        call<TripNow>(`/trips/${encodeURIComponent(id)}/now`),
        readMine(),
      ]);
      const current = get().read;
      if (current.kind !== 'read' || current.trip.id !== id) return;
      if (trip.status === 200 && trip.data && now.status === 200 && now.data)
        set({ read: { ...current, trip: trip.data, now: now.data } });
    },

    async loadPack(stageId) {
      const read = get().read;
      if (read.kind !== 'read') return;
      const known = get().packs[stageId];
      if (known && known.kind !== 'error') return;
      const T = words();
      const stage = read.trip.stages.find(s => s.id === stageId);
      if (!stage) return;
      set(state => ({ packs: { ...state.packs, [stageId]: { kind: 'loading' } } }));
      const language = T.locale.startsWith('fr') ? 'fr' : 'en';
      const base = `/trips/${encodeURIComponent(read.trip.id)}/stages/${encodeURIComponent(stageId)}`;
      const located = Number.isFinite(stage.place.lat) && Number.isFinite(stage.place.lng);
      type Answer = { status: number; data: any };
      const refused: Answer = { status: 400, data: { error: 'StageNotLocated' } };
      const [events, sights] = located
        ? await Promise.all([
            call<any>(`${base}/events?lang=${language}`),
            call<any>(`${base}/sights?lang=${language}`),
          ])
        : [refused, refused];
      if (events.status === 401) return toLogin();
      const things: Thing[] = [
        ...(events.status === 200 && events.data ? events.data.events : []).map((e: any) => ({ ...e, pack: 'events' })),
        ...(sights.status === 200 && sights.data ? sights.data.sights : []).map((s: any) => ({ ...s, pack: 'sights' })),
      ];
      const source: Source | null = (events.status === 200 && events.data?.source) || (sights.status === 200 && sights.data?.source) || null; // prettier-ignore
      const error = [events, sights].find(a => a.status !== 200)?.data?.error;
      const pack: Pack =
        things.length || (events.status === 200 && sights.status === 200)
          ? { kind: 'read', things, source }
          : { kind: 'error', text: (error && (T.eventErrors?.[error] || T.errors?.[error])) || T.network };
      set(state => ({ packs: { ...state.packs, [stageId]: pack } }));
    },

    setTab: tab => set({ tab }),
    openSheet: patch => set(state => ({ sheet: true, finder: { ...state.finder, said: null, ...patch } })),
    closeSheet: () => set({ sheet: false }),
    setFinder: patch => set(state => ({ finder: { ...state.finder, ...patch } })),

    async add(thing, stage) {
      const { read, command, auth } = get();
      if (read.kind !== 'read' || !command) return false;
      const day = dayFor(thing, stage, read.now.today);
      const located = thing.place && Number.isFinite(thing.place.lat) && Number.isFinite(thing.place.lng);
      const visit = {
        title: thing.title.slice(0, 120),
        kind: isAgendaKind(thing.kind) ? thing.kind : 'activity',
        day,
        time: thing.pack === 'events' ? (thing.time ?? null) : null,
        place: located ? thing.place : null,
        note: thing.summary ? thing.summary.slice(0, 2000) : null,
        url: httpLink(thing.url),
        window: windowOf(thing),
        // The card it is kept from (ADR 242): the guides other travellers shared of it are offered to the visit.
        sourceId: thing.id.slice(0, 200),
      };
      const done = await command(`/trips/${encodeURIComponent(read.trip.id)}/visits`, {
        body: { visits: [visit] },
        auth,
      });
      if (!done) return false;
      set(state => ({ finder: { ...state.finder, added: { ...state.finder.added, [thing.id]: day } } }));
      await get().reread();
      return true;
    },

    async write({ title, day, time, url }) {
      const { read, command, auth } = get();
      if (read.kind !== 'read' || !command) return false;
      const visit = { title: title.slice(0, 120), kind: 'other', day, time, place: null, note: null, url };
      const done = await command(`/trips/${encodeURIComponent(read.trip.id)}/visits`, {
        body: { visits: [visit] },
        auth,
      });
      if (!done) return false;
      await get().reread();
      return true;
    },
  };
});

/**
 * A page of the site from the dashboard's (`../bookings/`), with its query and its hash, keeping what the address kept (`?api=` on a
 * local try), as the site's links do.
 */
export function pageLink(path: string, query: Record<string, string> = {}, hash = ''): string {
  const params = new URLSearchParams(S().keep.replace(/^\?/, ''));
  for (const [name, value] of Object.entries(query)) params.set(name, value);
  const search = params.toString();
  return `../${path}${search ? `?${search}` : ''}${hash ? `#${encodeURIComponent(hash)}` : ''}`;
}
