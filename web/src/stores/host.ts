import { create } from 'zustand';

import { loginBackHere } from '@web/hooks/useSignedInBackHere';
import { S, words } from '@web/lib/akoste';

/** A listing as GET /listings/mine answers it: what the host's page reads of it. */
export type Listing = {
  id: string;
  title: string;
  city: string;
  status: string;
  visibility?: string;
  organisationId?: string | null;
  photos?: { id: string; url: string }[];
  location?: { latitude: number; longitude: number; postalCode?: string | null } | null;
  settings?: string[];
  proposedSettings?: { wording: string; family: string }[];
  arrivalInstructions?: string | null;
  timeZone?: string | null;
  timeZoneFrom?: string | null;
  free?: boolean;
  freeMaxNights?: number | null;
  freeCardRequired?: boolean;
  bookingMode?: string;
  eventVenue?: { attendees: number; sleeps: number; eventTypes: string[]; deposit: number } | null;
  [name: string]: unknown;
};

/** A room of one of the host's hotels: the listing it is, its hotel and its room type (ADR 109). */
export type Unit = { hotel: string; type: string };

type Phase = 'idle' | 'loading' | 'notAHost' | 'failed' | 'read';

type HostState = {
  auth: string | null;
  phase: Phase;
  listings: Listing[];
  units: Map<string, Unit>;
  /** The listing the address names (`#<listing id>`), whose page is shown alone; '' for the list. */
  named: string;
  load(auth: string): Promise<void>;
  /** What a tool changed on a listing, for every part of the page that shows it (its pills, its cover). */
  patch(id: string, change: Partial<Listing>): void;
  /** The listing the address names, read again (a click, a link, the back button). */
  follow(): void;
};

const namedInAddress = (): string => decodeURIComponent(location.hash.slice(1));

/** The rooms of the caller's hotels, each an ordinary listing: listing id → its hotel and its room type. */
async function unitsOfMyHotels(auth: string): Promise<Map<string, Unit>> {
  const units = new Map<string, Unit>();
  const mine = await S().call<{ id: string; name: string; roomTypes: { id: string; name: string }[] }[]>(
    '/establishments/mine',
    { auth },
  );
  if (mine.status !== 200 || !Array.isArray(mine.data)) return units;
  await Promise.all(
    mine.data.flatMap(e =>
      e.roomTypes.map(async t => {
        const r = await S().call<{ unitIds: string[] }>(
          `/establishments/${encodeURIComponent(e.id)}/room-types/${encodeURIComponent(t.id)}`,
          { auth },
        );
        if (r.status === 200 && r.data) for (const id of r.data.unitIds) units.set(id, { hotel: e.name, type: t.name });
      }),
    ),
  );
  return units;
}

/**
 * The host's listings page (the site's former host.js): the listings the host has (GET /listings/mine), the rooms of their hotels among them,
 * and the one the address names. Every tool of a listing reads it here, and says here what it changed.
 */
export const useHost = create<HostState>((set, get) => ({
  auth: null,
  phase: 'idle',
  listings: [],
  units: new Map(),
  named: '',
  load: async auth => {
    if (get().phase !== 'idle') return;
    set({ auth, phase: 'loading' });
    const r = await S().call<Listing[]>('/listings/mine', { auth });
    if (r.status === 401) {
      S().token.clear();
      location.href = loginBackHere('../login/');
      return;
    }
    if (r.status === 403) return set({ phase: 'notAHost' });
    if (r.status !== 200 || !Array.isArray(r.data)) return set({ phase: 'failed' });
    const units = await unitsOfMyHotels(auth);
    set({ phase: 'read', listings: r.data, units, named: namedInAddress() });
  },
  patch: (id, change) => set(state => ({ listings: state.listings.map(l => (l.id === id ? { ...l, ...change } : l)) })),
  follow: () => set({ named: namedInAddress() }),
}));

/** A listing's status in a pill, in the page's words. */
export const statusWord = (status: string): string => words().status?.[status] || status;
