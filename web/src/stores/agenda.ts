import { create } from 'zustand';

import { rangeOf as rangeOfDays, today, type Agenda } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';

export type AgendaMode = 'list' | 'week' | 'month';

export type { Agenda, AgendaItem, AgendaTrip } from '@web/lib/agenda';
export { firstOfMonth, monday, today } from '@web/lib/agenda';

/** The days a mode shows from its anchor: the list from the anchor on, a week from its Monday, a month by whole weeks. */
export const rangeOf = (mode: AgendaMode, anchor: string): { from: string; to: string | null } =>
  rangeOfDays(mode, anchor);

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

/** The calendar page's state (the site's former calendar.js): the mode and day asked, the agenda read for them (GET /agenda). */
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
