import { create } from 'zustand';

import { S } from '@web/lib/akoste';

export type Organisation = { id: string; name: string };
export type Trader = {
  legalName: string;
  registrationNumber: string;
  address: string;
  mediator?: { name: string; website: string } | null;
};
export type Translation = { language: string; name?: string; description?: string };
export type RoomType = {
  id: string;
  name: string;
  description?: string;
  capacity: number;
  nightlyPrice: number;
  currency: string;
  units: any;
  language?: string | null;
  translations?: Translation[];
};
export type Establishment = {
  id: string;
  name: string;
  description: string;
  address: string;
  city: string;
  country: string;
  currency: string;
  status: string;
  receptionHours: { from: string; to: string } | null;
  location: { latitude: number; longitude: number } | null;
  language?: string | null;
  translations?: Translation[];
  roomTypes: RoomType[];
};

type HotelsState = {
  auth: string | null;
  /** The organisation and its trader information, read again after each change; null before they are first read. */
  setup: { organisations: Organisation[]; trader: Trader | null; read: number } | null;
  /** The establishments, each reading of them drawn anew (`read`). */
  list:
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'read'; establishments: Establishment[]; read: number };
  init(auth: string): void;
  start(): Promise<void>;
  prerequisites(): Promise<void>;
  load(): Promise<void>;
};

const signedOut = () => {
  S().token.clear();
  location.href = '../login/' + S().keep;
};

let reads = 0;

/**
 * The hotels page's state (the site's former hotels.js, ADR 109): the organisation and its trader information first (GET /organisations/mine,
 * GET /hosts/me/trader), then each establishment of it (GET /establishments/mine). What a change made is read again.
 */
export const useHotels = create<HotelsState>((set, get) => ({
  auth: null,
  setup: null,
  list: { kind: 'idle' },
  init: auth => set({ auth }),
  async start() {
    await get().prerequisites();
    await get().load();
  },
  async prerequisites() {
    const { auth } = get();
    const [o, t] = await Promise.all([
      S().call<Organisation[]>('/organisations/mine', { auth }),
      S().call<Trader>('/hosts/me/trader', { auth }),
    ]);
    if (o.status === 401) return signedOut();
    const organisations = o.status === 200 && Array.isArray(o.data) ? o.data : [];
    const trader = t.status === 200 && t.data && t.data.legalName ? t.data : null;
    set({ setup: { organisations, trader, read: ++reads } });
  },
  async load() {
    set({ list: { kind: 'loading' } });
    const r = await S().call<Establishment[]>('/establishments/mine', { auth: get().auth });
    if (r.status === 401) return signedOut();
    if (r.status !== 200) return set({ list: { kind: 'failed' } });
    set({ list: { kind: 'read', establishments: r.data || [], read: ++reads } });
  },
}));
