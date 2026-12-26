import { create } from 'zustand';

/** A booking made on Akoste or a stay taken elsewhere, as GET /hosts/me/bookings answers it. */
export type HostEntry = {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  nights?: number;
  elsewhere?: boolean;
  status: string;
  channel?: string | null;
  guestName?: string | null;
  guestErased?: boolean;
  guests?: number | null;
  amount?: number | null;
  total?: number;
  currency?: string | null;
  paidAt?: string | null;
  travellerId?: string;
};

export type HostBookingsBody =
  | { kind: 'empty' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'notAHost' }
  | { kind: 'read'; entries: HostEntry[] };

/**
 * The page of the bookings a host received (the site's former host-bookings.js): what the range form asked, what the API answered, the
 * listings' titles and the origin the list is filtered on. The form writes it, the list reads it.
 */
type HostBookingsState = {
  body: HostBookingsBody;
  titles: Map<string, string> | null;
  origin: string;
  /** The range the form says now (its fields, read when the list is drawn). */
  range: () => { from: string; to: string };
  set(part: Partial<Omit<HostBookingsState, 'set'>>): void;
};

export const useHostBookings = create<HostBookingsState>(set => ({
  body: { kind: 'empty' },
  titles: null,
  origin: 'all',
  range: () => ({ from: '', to: '' }),
  set: part => set(part),
}));
