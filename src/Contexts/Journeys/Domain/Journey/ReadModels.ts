import { JourneyConstraintsValue, JourneyKind, JourneyQuoteNote, JourneyStatus } from './DTOs';

/**
 * A journey as it is kept: its constraints at its revision, whether it is open, when it started and last changed, and the references
 * its owner noted — the listing chosen, the quote with the revision it was noted at. What they are now is read from their owners.
 */
export interface JourneyView {
  id: string;
  kind: JourneyKind;
  revision: number;
  status: JourneyStatus;
  constraints: JourneyConstraintsValue;
  listingId: string | null;
  quote: JourneyQuoteNote | null;
  startedAt: string;
  changedAt: string;
}

/** A listing as Journeys asks Listings for it (JourneyListings): a published one, its title, city, capacity and how it is booked. */
export interface JourneyListing {
  id: string;
  title: string;
  city: string;
  capacity: number;
  /** True when it is booked at once; false when the host is asked first (a request). */
  instantBooking: boolean;
}

/** A quote as Journeys asks Booking for it (JourneyStays): one of the caller's, its stay, its total and what binds an approval to it. */
export interface JourneyQuote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children: number;
  /** In the minor unit of `currency`. */
  total: number;
  currency: string;
  /** When the quote stops being valid, an ISO instant. */
  validUntil: string;
  digest: string;
}

/** A booking of the caller as Journeys asks Booking for it (JourneyStays), found by the key the journey proposed. */
export interface JourneyBooking {
  id: string;
  status: string;
}

/** Where a journey stands, read at each reading, never stored (ADR 195). */
export const JOURNEY_PHASES = ['gathering', 'choosing', 'quoting', 'approving', 'booked', 'abandoned'] as const;
export type JourneyPhase = (typeof JOURNEY_PHASES)[number];

/** What the person is asked when a constraint is missing: a place, dates, a party, or what their budget bounds. */
export type JourneyQuestion = 'place' | 'dates' | 'party' | 'budgetBasis';

/**
 * The one next step a journey allows (ADR 195): to ask the person (`ask`, naming what), or to call an existing operation by its public
 * name (`call`) with its arguments filled in. The journey runs none of them: the assistant does, under the operation's own rules.
 */
export interface JourneyStep {
  kind: 'ask' | 'call';
  /** The public name of the operation to call (SearchListings, QuoteStay, RequestApproval, GetBooking, GetBookingPayment); null to ask. */
  operation: string | null;
  /** The operation's arguments, by name, as its tool takes them; null to ask. */
  arguments: Record<string, unknown> | null;
  /** What to ask the person; empty for a call. */
  ask: JourneyQuestion[];
  /** Why this step, in a sentence. */
  why: string;
}

/** The listing chosen, as Listings says it now: `available` false when it is no longer offered, its details then unknown. */
export interface JourneyListingRead {
  id: string;
  available: boolean;
  title: string | null;
  city: string | null;
  capacity: number | null;
  instantBooking: boolean | null;
}

/** The quote noted, as Booking says it, with the revision it was noted at, whether that is the journey's now, and whether it expired. */
export interface JourneyQuoteRead extends JourneyQuote {
  notedAtRevision: number;
  current: boolean;
  expired: boolean;
}

/** The booking found by a key the journey proposed, with the revision whose key found it. */
export interface JourneyBookingRead extends JourneyBooking {
  revision: number;
}

/**
 * A journey as its owner reads it: what is kept, and what its references are now, read from their owners at this reading — the
 * listing chosen, the quote noted, the booking found by the journey's key — with where it stands and its one next step.
 */
export interface JourneyStandingView extends Omit<JourneyView, 'listingId' | 'quote'> {
  phase: JourneyPhase;
  listing: JourneyListingRead | null;
  quote: JourneyQuoteRead | null;
  /** The idempotency key the journey proposes to BookStay at its revision: what finds its booking again. */
  bookingKey: string;
  booking: JourneyBookingRead | null;
  nextSteps: JourneyStep[];
}
