import type { ComponentChildren } from 'preact';
import { create } from 'zustand';

/** What the page's alert box says (`#alert`): one message at a time, of a kind the site's CSS draws (notice, error, success). */
export type AlertKind = 'notice' | 'error' | 'success' | string;

type AlertState = {
  kind: AlertKind | null;
  message: ComponentChildren;
  /** Bumped at each message, so that the box takes the focus again for the same text. */
  shown: number;
  show(kind: AlertKind, message: ComponentChildren): void;
  hide(): void;
};

export const useAlert = create<AlertState>(set => ({
  kind: null,
  message: null,
  shown: 0,
  show: (kind, message) => set(state => ({ kind, message, shown: state.shown + 1 })),
  hide: () => set({ kind: null, message: null }),
}));
