import { create } from 'zustand';

import { daysOfEvent } from '@web/components/molecules/TimeChoice';
import { today } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import type { DeckCardData } from '@web/stores/trip';

export type NearCard = DeckCardData & { day: string; pack: 'events' | 'sights' };
type Source = { name: string; licence: string; url?: string };

export type NearDeck =
  | { kind: 'closed' }
  | { kind: 'loading' }
  | { kind: 'error'; text: string }
  | { kind: 'read'; serial: number; cards: NearCard[]; at: number; busy: boolean; source: Source | null; asked: Ask };

/** What the search asked beyond its first look: what was passed proposed again, every circle three times as wide. */
export type Ask = { again?: boolean; wider?: boolean };

let serials = 0;

/**
 * The things to do around where the traveller is, today, one card at a time (« Flâner là où vous êtes », the owner, 1 January 2027):
 * read at their position (GET /activities), over « Aujourd'hui », without going to their calendar.
 */
/** The point the deck was last opened on, for « see again » and « look farther ». */
let point: { latitude: number; longitude: number } | null = null;

export const useNearDeck = create<{
  deck: NearDeck;
  /** Around a point; `ask` adds to what the last search asked (again, wider), on the same point when none is given. */
  open(latitude: number, longitude: number, ask?: Ask): Promise<void>;
  more(ask: Ask): Promise<void>;
  patch(serial: number, patch: Partial<Extract<NearDeck, { kind: 'read' }>>): void;
  close(): void;
}>((set, get) => ({
  deck: { kind: 'closed' },
  async open(latitude, longitude, ask = {}) {
    const T = words();
    point = { latitude, longitude };
    set({ deck: { kind: 'loading' } });
    const day = today();
    const lang = T.locale.startsWith('fr') ? 'fr' : 'en';
    const query =
      `?lat=${latitude}&lng=${longitude}&from=${day}&to=${day}&lang=${lang}` +
      (ask.again ? '&again=true' : '') +
      (ask.wider ? '&wider=true' : '');
    const { status, data } = await S()
      .call<any>('/activities' + query, { auth: S().token.get() })
      .catch(() => ({ status: 0, data: null }));
    if (get().deck.kind !== 'loading') return;
    if (status === 401) return void (location.href = '../login/' + S().keep);
    if (status !== 200 || !data) {
      const error = data && data.error;
      return set({
        deck: { kind: 'error', text: (error && (T.eventErrors?.[error] || T.errors?.[error])) || T.network },
      });
    }
    const cards: NearCard[] = [
      ...data.events.map((event: any) => ({ ...event, pack: 'events', days: daysOfEvent(event) })),
      ...data.sights.map((sight: any) => ({ ...sight, pack: 'sights', time: null, days: sight.openDays })),
    ];
    set({
      deck: { kind: 'read', serial: ++serials, cards, at: 0, busy: false, source: data.source ?? null, asked: ask },
    });
  },
  async more(ask) {
    const deck = get().deck;
    if (!point) return;
    await get().open(point.latitude, point.longitude, { ...(deck.kind === 'read' ? deck.asked : {}), ...ask });
  },
  patch(serial, patch) {
    const deck = get().deck;
    if (deck.kind === 'read' && deck.serial === serial) set({ deck: { ...deck, ...patch } });
  },
  close() {
    set({ deck: { kind: 'closed' } });
  },
}));
