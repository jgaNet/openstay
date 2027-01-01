import { create } from 'zustand';

import { daysOfEvent } from '@web/components/molecules/TimeChoice';
import { today } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import type { DeckCardData } from '@web/stores/trip';

export type NearCard = DeckCardData & { day: string; pack: 'events' | 'sights' };
type Source = { name: string; licence: string; url?: string };
export type NearPack = 'events' | 'sights';
export type NearOnly = 'meals' | 'noMeals';

export type NearDeck =
  | { kind: 'closed' }
  | { kind: 'loading'; pack: NearPack }
  | { kind: 'error'; pack: NearPack; text: string }
  | {
      kind: 'read';
      serial: number;
      pack: NearPack;
      only?: NearOnly;
      cards: NearCard[];
      at: number;
      busy: boolean;
      source: Source | null;
      asked: Ask;
    };

/** What the search asked beyond its first look: what was passed proposed again, every circle three times as wide. */
export type Ask = { again?: boolean; wider?: boolean };

let serials = 0;

/** The point the traveller is at, for the menu and each deck it opens. */
let point: { latitude: number; longitude: number } | null = null;
/** What was found there for an ask, read once for the menu and the decks it opens. */
let found: { key: string; events: NearCard[]; sights: NearCard[]; source: Source | null } | null = null;

const keyOf = (ask: Ask) =>
  `${point?.latitude},${point?.longitude}|${ask.again ? 1 : 0}${ask.wider ? 1 : 0}|${today()}`;

/** GET /activities at the point, for today: what is found, or the refusal's words. */
async function read(ask: Ask): Promise<{ found: NonNullable<typeof found> } | { failure: string } | null> {
  const T = words();
  if (!point) return null;
  const key = keyOf(ask);
  if (found && found.key === key) return { found };
  const day = today();
  const lang = T.locale.startsWith('fr') ? 'fr' : 'en';
  const query =
    `?lat=${point.latitude}&lng=${point.longitude}&from=${day}&to=${day}&lang=${lang}` +
    (ask.again ? '&again=true' : '') +
    (ask.wider ? '&wider=true' : '');
  const { status, data } = await S()
    .call<any>('/activities' + query, { auth: S().token.get() })
    .catch(() => ({ status: 0, data: null }));
  if (status === 401) {
    location.href = '../login/' + S().keep;
    return null;
  }
  if (status !== 200 || !data) {
    const error = data && data.error;
    return { failure: (error && (T.eventErrors?.[error] || T.errors?.[error])) || T.network };
  }
  found = {
    key,
    events: data.events.map((event: any) => ({ ...event, pack: 'events', days: daysOfEvent(event) })),
    sights: data.sights.map((sight: any) => ({ ...sight, pack: 'sights', time: null, days: sight.openDays })),
    source: data.source ?? null,
  };
  return { found };
}

/**
 * The things to do around where the traveller is, today (« Flâner là où vous êtes », the owner, 1 January 2027), as « Flâner à … »
 * offers them at a stage: a menu first — the outings, the places to see, the tables, where to sleep, a link of one's own — each
 * opening its deck, one card at a time, read at their position (GET /activities), over « Aujourd'hui ».
 */
export const useNearDeck = create<{
  /** The menu over the page: what to look for around the traveller. */
  menu: boolean;
  /** Whether tables were found around them: the menu shows « Restos » only then, as a stage's does. */
  meals: boolean;
  deck: NearDeck;
  /** At a point: the menu opens, and what is around is read for it. */
  open(latitude: number, longitude: number): Promise<void>;
  closeMenu(): void;
  /** One deck: the outings, or the places to see (without the tables, or the tables only); `ask` adds to what it asked. */
  openPack(pack: NearPack, only?: NearOnly, ask?: Ask): Promise<void>;
  patch(serial: number, patch: Partial<Extract<NearDeck, { kind: 'read' }>>): void;
  close(): void;
}>((set, get) => ({
  menu: false,
  meals: false,
  deck: { kind: 'closed' },
  async open(latitude, longitude) {
    point = { latitude, longitude };
    set({ menu: true, meals: false, deck: { kind: 'closed' } });
    const answer = await read({});
    if (answer && 'found' in answer) set({ meals: answer.found.sights.some(s => s.kind === 'meal') });
  },
  closeMenu() {
    set({ menu: false });
  },
  async openPack(pack, only, ask = {}) {
    set({ menu: false, deck: { kind: 'loading', pack } });
    const answer = await read(ask);
    const deck = get().deck;
    if (!answer || deck.kind !== 'loading' || deck.pack !== pack) return;
    if ('failure' in answer) return set({ deck: { kind: 'error', pack, text: answer.failure } });
    const all = pack === 'events' ? answer.found.events : answer.found.sights;
    set({
      deck: {
        kind: 'read',
        serial: ++serials,
        pack,
        only,
        cards: all.filter(card => !only || (only === 'meals') === (card.kind === 'meal')),
        at: 0,
        busy: false,
        source: answer.found.source,
        asked: ask,
      },
    });
  },
  patch(serial, patch) {
    const deck = get().deck;
    if (deck.kind === 'read' && deck.serial === serial) set({ deck: { ...deck, ...patch } });
  },
  close() {
    set({ deck: { kind: 'closed' } });
  },
}));

/** What was read is read again on the next ask: after a card is passed or kept, it is no longer proposed. */
export const forgetFound = () => {
  found = null;
};

/** Where to sleep around the traveller: the search in a square of 10 km around them, from tonight to tomorrow. */
export const pointNow = () => point;
