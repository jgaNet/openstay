import { create } from 'zustand';

/**
 * The listing page's state (the site's former listing.js), shared by what it shows of the listing and the stay card beside it: the listing as
 * the API answers it, and the labels of the events a venue takes in the reader's language (the event-venues storm).
 */
type ListingState = {
  listing: any | null;
  eventLabels: Map<string, string>;
  /** The stay form, hidden when there is nothing to ask a stay of. */
  formHidden: boolean;
  loaded(listing: any, eventLabels: Map<string, string>): void;
  hideForm(): void;
};

export const useListing = create<ListingState>(set => ({
  listing: null,
  eventLabels: new Map(),
  formHidden: false,
  loaded: (listing, eventLabels) => set({ listing, eventLabels }),
  hideForm: () => set({ formHidden: true }),
}));
