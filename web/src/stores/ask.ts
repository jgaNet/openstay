import { create } from 'zustand';

import {
  keepDestination,
  keptCriteria,
  keptDestination,
  type Blank,
  type Criteria,
  type Destination,
} from '@web/lib/ask';

/**
 * The home page's request (web/static/index.html's own script), shared by its sentence, its editor and its destination menu: the
 * criteria the blanks say, the blank whose editor is open (and the last one opened, which the editor keeps while hidden, as the
 * site's did), where the request goes and whether its menu is open. `focus` asks the page to move the focus once it is drawn.
 */
type AskState = {
  q: Criteria;
  opened: Blank | null;
  /** The editor as it was last opened: its blank, the criteria it was opened on, and how many times one was opened. */
  edit: { name: Blank; q: Criteria; n: number } | null;
  destination: Destination;
  menu: boolean;
  focus: { on: string; n: number } | null;
  choose(dest: Destination): void;
  openMenu(open: boolean): void;
  set(q: Criteria): void;
  change(patch: Partial<Criteria>): void;
  openEditor(name: Blank): void;
  closeEditor(refocus: boolean): void;
  focusOn(selector: string): void;
};

const kept = keptDestination();
if (kept) keepDestination(kept);

export const useAsk = create<AskState>((set, get) => ({
  q: keptCriteria(),
  opened: null,
  edit: null,
  destination: kept || 'akoste',
  menu: false,
  focus: null,
  choose: dest => {
    set({ destination: dest });
    keepDestination(dest);
  },
  openMenu: open => set({ menu: open }),
  set: q => set({ q }),
  change: patch => set(state => ({ q: { ...state.q, ...patch } })),
  openEditor: name => set(state => ({ opened: name, edit: { name, q: state.q, n: (state.edit?.n ?? 0) + 1 } })),
  closeEditor: refocus => {
    const name = get().opened;
    set({ opened: null });
    if (refocus && name) get().focusOn(`#ask-sentence [data-blank="${name}"]`);
  },
  focusOn: on => set(state => ({ focus: { on, n: (state.focus?.n ?? 0) + 1 } })),
}));
