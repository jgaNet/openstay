import { create } from 'zustand';

/**
 * The search page's state (the site's former search.js), shared by its form, its results and its map: what is asked (the address read, shown
 * in the form), whether the dates are flexible, the title and the status line of the results, the cards found and the map's pins.
 * The search itself is the page's (`pages/search/search.ts`): it writes here what it found.
 */
export type SearchStatus = { text: string; kind: string };

export type SearchPin = {
  id: string;
  latitude: number;
  longitude: number;
  label: string;
  href: string;
  price: string;
  amount: number;
};

/** A card of the results: a home (with its total, or its free stays in a period) or a hotel's room type. */
export type SearchCard =
  | { kind: 'home'; id: string; listing: any; total: any; query: any; windows: any[] | null; price: number }
  | { kind: 'room'; id: string; type: any; query: any; price: number };

type SearchState = {
  /** What is asked, as the form shows it; `shown` is bumped each time the form is to show it again. */
  query: any | null;
  shown: number;
  flexible: boolean;
  title: string;
  status: SearchStatus;
  busy: boolean;
  cards: SearchCard[];
  /** The map's pins, and whether it is shown: null, hidden. */
  map: { pins: SearchPin[]; drawn: number } | null;
  showQuery(query: any): void;
  setFlexible(on: boolean): void;
  say(text: string, kind?: string): void;
};

export const useSearch = create<SearchState>(set => ({
  query: null,
  shown: 0,
  flexible: false,
  title: '',
  status: { text: '', kind: '' },
  busy: false,
  cards: [],
  map: null,
  showQuery: query => set(state => ({ query, flexible: Boolean(query.flexible), shown: state.shown + 1 })),
  setFlexible: on => set({ flexible: on }),
  say: (text, kind = '') => set({ status: { text, kind } }),
}));
