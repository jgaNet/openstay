import {
  clausesOf,
  moreSaid,
  sentenceOf,
  type AskMoreWords,
  type Blanks,
  type ClauseWords,
  type Clauses,
} from '@web/lib/askSearch';
import { U } from '@web/lib/searchQuery';

/**
 * The home page's request (web/static/index.html's own script): a sentence with blanks whose criteria understand.js reads and says
 * (`window.AkosteUnderstand`), kept for the tab (sessionStorage), and where it is sent — Akoste's search, or the person's
 * assistant with Akoste in it — remembered in this browser only (localStorage).
 */
export type Blank = 'kind' | 'place' | 'dates' | 'guests' | 'budget' | Clause | 'more';
/** The clauses a request may add after its blanks, each said once set: every filter of a search. */
export type Clause = 'rating' | 'amenities' | 'setting' | 'options' | 'language';
export const CLAUSES: Clause[] = ['rating', 'amenities', 'setting', 'options', 'language'];
export type Destination = 'akoste' | 'chatgpt' | 'claude';

export type Criteria = {
  city: string | null;
  region: string | null;
  area: unknown;
  radius: number | string | null;
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
  month: number | null;
  guests: number;
  maxPrice: number | null;
  pets: boolean;
  free: boolean;
  kind: string | null;
  settings: string[];
  instant: boolean;
  flexibleCancellation: boolean;
  verified: boolean;
  minRating: string;
  deals: boolean;
  writtenIn: string;
  amenities: string[];
  [field: string]: unknown;
};

/** What a blank says (understand.js's `blanks`): its words, and whether it is still a question or loose (a month, no day). */
export type Said = { text: string; empty?: boolean; loose?: boolean };
export type Extra = { field: string; text: string };

export const KEPT = 'akoste.askCriteria';
export const DEST = 'akoste.askDestination';
export const DESTINATIONS: Destination[] = ['akoste', 'chatgpt', 'claude'];
/** The blanks in the order they are asked: a filled one leads to the next still empty. */
export const ORDER: ('place' | 'dates')[] = ['place', 'dates'];

export const EMPTY = (): Criteria => ({ city: null, region: null, area: null, radius: null, checkIn: null, checkOut: null, nights: null, month: null, guests: 2, maxPrice: null, pets: false, free: false, kind: null, settings: [], instant: false, flexibleCancellation: false, verified: false, minRating: '', deals: false, writtenIn: '', amenities: [] }); // prettier-ignore

export const understood = (): any => U();

const pad = (n: number) => String(n).padStart(2, '0');
// The visitor's own day, read once: "ce week-end" in a suggestion is theirs.
const now = new Date();
export const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

let known: string[] | null = null;
/** The towns of the example listings, marked as such on every card (examples.js). */
export function towns(): string[] {
  if (!known) {
    const E = (window as any).AKOSTE_EXAMPLES;
    const listings: { c: string }[] = E ? [...E.list(), ...E.rooms()] : [];
    known = [...new Set(listings.map(l => l.c.split(',')[0].trim()))];
  }
  return known;
}

/** The places the place blank suggests: the example towns, then the regions understand.js knows. */
export const placesOf = (language: string): string[] => [
  ...new Set([...towns(), ...understood().placeNames(language)]),
];

/** The criteria kept for this tab, over the empty ones. */
export function keptCriteria(): Criteria {
  try {
    return { ...EMPTY(), ...JSON.parse(sessionStorage.getItem(KEPT) || '{}') };
  } catch {
    return EMPTY();
  }
}

/** Only what the home page's sentence says is kept: the search page's filters, journeys and periods stay in its address. */
export function keepCriteria(q: Criteria): void {
  try {
    const kept = Object.fromEntries(Object.keys(EMPTY()).map(k => [k, q[k]]));
    sessionStorage.setItem(KEPT, JSON.stringify(kept));
  } catch {
    /* a private window keeps nothing */
  }
}

/** The destination remembered in this browser, if it is one the menu offers; Akoste's search otherwise. */
export function keptDestination(): Destination | null {
  try {
    const dest = localStorage.getItem(DEST) || 'akoste';
    return DESTINATIONS.includes(dest as Destination) ? (dest as Destination) : null;
  } catch {
    return 'akoste';
  }
}

export function keepDestination(dest: Destination): void {
  try {
    localStorage.setItem(DEST, dest);
  } catch {
    /* a private window keeps nothing */
  }
}

/** What the place blank changes in the criteria: a whole request typed there is read all, as the person said it. */
export function placeSaid(q: Criteria, said: string, language: string): Criteria {
  const next = { ...q };
  // A département picked among the suggestions carries its number (« Finistère (29) »): a place, not a request to understand.
  if (!understood().regionCode(said) && (/\d/.test(said) || said.split(/\s+/).length > 4)) {
    const r = understood().understand(said, { lang: language, today, towns: towns() });
    for (const [k, x] of Object.entries(r))
      if (x !== null && x !== false && !(Array.isArray(x) && !x.length)) next[k] = x;
    if (r.city) Object.assign(next, { region: null, area: null });
  } else Object.assign(next, understood().placeOf(said, language));
  return next;
}

/** A suggestion's criteria, as if the person had said it. */
export function suggested(text: string, language: string): Criteria {
  const q: Criteria = { ...EMPTY(), ...understood().understand(text, { lang: language, today, towns: towns() }) };
  q.guests = q.guests || 2;
  return q;
}

/** The words of the request, in the page's language (the site's `UT`). */
export type AskWords = {
  lang: 'fr' | 'en';
  /** The sentence's own name, for a screen reader. */
  sentence: string;
  lead: string;
  forW: string;
  names: Record<Blank, string>;
  kinds: Record<string, string>;
  placeLabel: string;
  placeHint: string;
  checkIn: string;
  checkOut: string;
  budgetLabel: string;
  anyPrice: string;
  apply: string;
  clear: string;
  cancel: string;
  remove: string;
  /** The clauses every filter is said by, and the « + préciser » blank that adds one. */
  clauses: ClauseWords;
  /** The search page's: what its sentence says beyond the home page's, and the fields its editor adds (askSearch.ts). */
  more?: AskMoreWords;
};

/** Each blank's words for the criteria (understand.js's `blanks`), with what the search page says beyond them. */
export const said = (q: Criteria, words: AskWords): Blanks =>
  moreSaid(understood().blanks(q, words.lang), q, words.more, words.lang);

/** The clauses the criteria say (only those set), in the page's words. */
export const clauses = (q: Criteria, words: AskWords): Clauses =>
  clausesOf(q, words.clauses, understood().blanks(q, words.lang).extras);

/** The sentence the blanks and the clauses say, for an assistant: every filter is in it. */
export const sentence = (q: Criteria, words: AskWords): string => sentenceOf(said(q, words), clauses(q, words), words);

/** The words of the destination menu, and how each assistant is told the request comes with Akoste. */
export type AskMenuCopy = {
  go: string;
  label: string;
  items: { dest: Destination; text: string; note?: string }[];
  addChatgpt: string;
  connect: string;
  chatgpt: string;
  claude: string;
};

/** The assistant's address, the request prefilled (?q=): the person reads it and sends it there. */
export const assistantUrl = (dest: Destination, text: string, copy: AskMenuCopy): string =>
  dest === 'chatgpt'
    ? 'https://chatgpt.com/?q=' + encodeURIComponent(copy.chatgpt + text)
    : 'https://claude.ai/new?q=' + encodeURIComponent(copy.claude + text);
