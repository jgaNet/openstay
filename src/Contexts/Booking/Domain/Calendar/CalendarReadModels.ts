import { OutsideCalendarFailure } from './OutsideCalendar';

/**
 * One listing of a host as the host's occupancy shows it, over a range of nights: how many of them the listing could be
 * booked (not blocked), how many confirmed bookings take, and the occupancy, a whole percentage of the first, rounded
 * down, 0 when the first is 0 (ADR 24).
 */
export interface ListingOccupancy {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  /** The nights a stay taken elsewhere takes among the available ones, apart from Port Ouvert's own (the outside-stays storm). */
  elsewhereNights: number;
  occupancy: number;
}

/** One night of a calendar as a screen reads it: whether a traveller may book it. */
export interface NightAvailability {
  /** The night, YYYY-MM-DD. */
  date: string;
  available: boolean;
  /**
   * `import` when an outside calendar's event blocks the night (feature 96), `channel` when the channel manager closed it (the
   * hotel-distribution storm), null otherwise.
   */
  source: 'import' | 'channel' | null;
  /** The night's restrictions, when it restricts a stay (the hotel-distribution storm); left out otherwise. */
  restrictions?: {
    minNightsFromArrival: number | null;
    closedToArrival: boolean;
    closedToDeparture: boolean;
  };
}

/**
 * An outside calendar a listing follows, as its host reads it: ISO instants, null until it happens (feature 96), and why its last fetch
 * failed, null once it is read (the calendar-sync-health storm).
 */
export interface ImportedCalendarView {
  url: string;
  lastAttemptAt: string | null;
  lastSyncAt: string | null;
  reason: OutsideCalendarFailure | null;
}

/** The nights a listing's confirmed bookings take in a calendar year, and the cap its city sets on them (feature 93); `cap` is `null` when none is set. */
export interface NightsBookedInYear {
  year: number;
  nights: number;
  /** The nights booked elsewhere in the year and not here, which the city's cap counts beside Port Ouvert's own (the outside-stays storm). */
  elsewhereNights: number;
  cap: number | null;
}

/** A night a calendar holds, as the calendar file reads it: who took it, and when a request's hold ends (null once confirmed). */
export interface CalendarSourceNight {
  night: string;
  bookingId: string;
  heldUntil: string | null;
  heldFor: string | null;
}

/** A calendar as its secret address reads it: the blocked nights and the nights taken, from the store (feature 95). */
export interface CalendarSource {
  listingId: string;
  blockedNights: string[];
  bookedNights: CalendarSourceNight[];
}

/** One event of the calendar file: the first night, the day after the last, and whether it is a booking or the host's block. */
export interface CalendarFileEvent {
  uid: string;
  /** YYYY-MM-DD: the first night. */
  start: string;
  /** YYYY-MM-DD: the day after the last night, a booking's check-out. */
  end: string;
  summary: 'Booked' | 'Blocked';
}

/** The calendar file of a listing: its events, and the instant every event was stamped with. */
export interface CalendarFile {
  /** An ISO instant. */
  stamp: string;
  events: CalendarFileEvent[];
}

/**
 * A conflict as the host reads it (feature 97): a confirmed booking shares nights with an event of an outside calendar, so the booking
 * stands and the event blocks nothing on them. `from` is the event's first night and `to` the day after its last (YYYY-MM-DD).
 */
export interface CalendarConflictView {
  bookingId: string;
  url: string;
  uid: string;
  from: string;
  to: string;
}

/**
 * The nights of a listing as its calendar says them at an instant, for another context that asks (the hotels storm): `free` while a
 * traveller may take the night, `booked` while a booking or a hold takes it, `blocked` while its host or an outside calendar keeps it.
 */
export interface ListingNightStates {
  listingId: string;
  /** In the order the nights were asked. */
  nights: { date: string; state: 'free' | 'booked' | 'blocked' }[];
}
