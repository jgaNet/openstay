import { HostPageOwner, ShowableListing } from './HostPage';

/**
 * A listing as a page may show it, with what decides whether it shows (`ShowableListing`) and what its card shows: the title in the
 * listing's own language, its city, the cover photo (the first of the host's order, null without one), and the nightly price the
 * search shows, in its currency, 0 for a listing hosted for free.
 */
export interface HostPageListingRead extends ShowableListing {
  title: string;
  city: string;
  coverPhoto: string | null;
  nightlyPrice: number;
  currency: string;
  free: boolean;
}

/** A page as stored, for the reads: its name, its owner, and what its owner picked (null until they pick). */
export interface HostPageRecord {
  id: string;
  name: string;
  owner: HostPageOwner;
  picked: string[] | null;
}

/**
 * A page as the reads find it: its record, and the listings it may show — the owner's own, and the ones picked, whoever's they are
 * now, in the owner's order, the most recently created first. Which of them it shows is the domain's (`listingsShownOn`).
 */
export interface HostPageRead extends HostPageRecord {
  listings: HostPageListingRead[];
}

/** A listing's card on the public page: what the search's card shows of it, and nothing private. */
export interface HostPageCard {
  id: string;
  title: string;
  city: string;
  coverPhoto: string | null;
  nightlyPrice: number;
  currency: string;
  free: boolean;
  /** Its rating as of today, `null` with no published review (ADR 61), as the search shows it. */
  rating: { overall: number; count: number } | null;
}

/** A page as anyone reads it at /h/{name}: its name, its owner's public name (null when it has none), and the cards it shows. */
export interface HostPageView {
  name: string;
  ownerName: string | null;
  listings: HostPageCard[];
}

/**
 * A page as the account who may change it reads it: its id and name, its owner, whether the owner has picked yet, the listings
 * picked (empty until they pick), and the ones the page shows now.
 */
export interface MyHostPageView {
  id: string;
  name: string;
  owner: HostPageOwner;
  picked: boolean;
  listingIds: string[];
  shownListingIds: string[];
}
