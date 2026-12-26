import { create } from 'zustand';

/**
 * My bookings page (the site's former bookings.js): which view the address names (the list, or one booking at `#<id>`), how many times it was
 * read (a new reading draws the view again), and when the copy shown was read, when it is the one kept for offline.
 */
type MyBookingsState = {
  id: string;
  reads: number;
  offlineAt: string | null;
  /** Reads the view the address names again. */
  read(): void;
  setOffline(at: string | null): void;
};

export const useMyBookings = create<MyBookingsState>(set => ({
  id: typeof location !== 'undefined' ? location.hash.replace(/^#/, '') : '',
  reads: 0,
  offlineAt: null,
  read: () => set(state => ({ id: location.hash.replace(/^#/, ''), reads: state.reads + 1 })),
  setOffline: at => set({ offlineAt: at }),
}));
