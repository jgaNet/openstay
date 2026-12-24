import { create } from 'zustand';

import { addDays } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';

export type AgendaMode = 'list' | 'week' | 'month';

export type AgendaItem = {
  id: string;
  origin: 'entry' | 'visit' | 'stage' | string;
  title: string;
  kind?: string;
  day: string;
  endDay?: string | null;
  time?: string | null;
  duration?: number | null;
  booked?: boolean;
  reservation?: string | null;
  overlaps?: string[];
  tripId?: string | null;
  tripName?: string | null;
  place?: { name?: string | null } | null;
  note?: string | null;
  url?: string | null;
};
export type AgendaTrip = { id: string; name: string; from: string; to: string };
export type Agenda = { items: AgendaItem[]; trips: AgendaTrip[] };

/** The person's own today, as their device says it: never the server's day, never a day in UTC. */
export const today = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const weekday = (iso: string) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
export const monday = (iso: string): string => addDays(iso, -weekday(iso));
export const firstOfMonth = (iso: string): string => `${iso.slice(0, 7)}-01`;
const lastOfMonth = (iso: string): string => {
  const d = new Date(firstOfMonth(iso) + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

/** The days a mode shows from its anchor: the list from the anchor on, a week from its Monday, a month by whole weeks. */
export function rangeOf(mode: AgendaMode, anchor: string): { from: string; to: string | null } {
  if (mode === 'week') return { from: monday(anchor), to: addDays(monday(anchor), 6) };
  if (mode === 'month') return { from: monday(firstOfMonth(anchor)), to: addDays(monday(lastOfMonth(anchor)), 6) };
  return { from: anchor, to: null };
}

// What a failed read says: a route the API does not answer yet (404, a server not yet up to date with the site) is not the
// person's connection; anything else that fails is.
export const failure = (status: number): string => (status === 404 ? words().unavailable : words().network);

type AgendaState = {
  auth: string | null;
  /** What is asked: the mode and the day it starts from. */
  mode: AgendaMode;
  anchor: string;
  /** What is drawn: the agenda as it was read, for the mode and the day it was read for; or why it could not be. */
  shown: { mode: AgendaMode; anchor: string; data: Agenda } | null;
  failed: string | null;
  /** The entry whose removal waits for a second gesture. */
  confirm: string | null;
  setup(auth: string): void;
  ask(mode: AgendaMode, anchor: string): void;
  setConfirm(id: string | null): void;
  load(): Promise<void>;
};

/** The calendar page's state (site/calendar.js): the mode and day asked, the agenda read for them (GET /agenda). */
export const useAgenda = create<AgendaState>((set, get) => ({
  auth: null,
  mode: 'list',
  anchor: today(),
  shown: null,
  failed: null,
  confirm: null,
  setup: auth => set({ auth }),
  ask: (mode, anchor) => set({ mode, anchor }),
  setConfirm: confirm => set({ confirm }),
  async load() {
    const { mode, anchor, auth } = get();
    const { from, to } = rangeOf(mode, anchor);
    const query = `?from=${from}${to ? `&to=${to}` : ''}`;
    const { status, data } = await S()
      .call<Agenda>('/agenda' + query, { auth })
      .catch(() => ({ status: 0, data: null }));
    if (status === 401) return void (location.href = '../login/' + S().keep);
    if (status !== 200 || !data || !Array.isArray(data.items)) return set({ failed: failure(status) });
    // Drawn for what is asked when it is drawn, as the site's page does.
    set({ shown: { mode: get().mode, anchor: get().anchor, data }, failed: null });
  },
}));
