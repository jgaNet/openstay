import { DomainEvent } from '@Architecture/Domain';

import { OutsideCalendarFailure } from './OutsideCalendar';

/**
 * A host blocked a range of nights. Asked for a range in which some nights were already blocked, it records this
 * fact only when at least one night changed: `from` and `to` are the range the host asked for.
 */
export class NightsBlockedEvent extends DomainEvent<{ listingId: string; from: string; to: string }> {}

/** A host freed a range of nights; recorded only when at least one blocked night in it was freed. */
export class NightsUnblockedEvent extends DomainEvent<{ listingId: string; from: string; to: string }> {}

/**
 * A booking took the nights of its stay: from the first night to the last one taken (both written YYYY-MM-DD). The
 * calendar records it with the booking's own fact, in the same transaction.
 */
export class NightsTakenEvent extends DomainEvent<{ listingId: string; bookingId: string; from: string; to: string }> {}

/**
 * The nights a request held were freed: it was declined, or it expired. From the first night freed to the last one
 * (both written YYYY-MM-DD). Recorded only when at least one night was freed.
 */
export class NightsReleasedEvent extends DomainEvent<{
  listingId: string;
  bookingId: string;
  from: string;
  to: string;
}> {}

/**
 * The host rotated the secret address of a listing's calendar: the one it had no longer reads it. Records the listing only,
 * never the address (feature 95).
 */
export class CalendarLinkRotatedEvent extends DomainEvent<{ listingId: string }> {}

/**
 * The host, or a manager of its organisation, gave the outside calendars a listing follows, replacing the ones it had
 * (feature 96). Records how many, never the addresses: an outside calendar's address is often a secret of its own.
 */
export class OutsideCalendarsLinkedEvent extends DomainEvent<{ listingId: string; calendars: number }> {}

/**
 * Nights an outside calendar's events hold were blocked here, where no event blocked them before: from the first night
 * to the last newly blocked (YYYY-MM-DD), and how many (feature 96).
 */
export class ImportedNightsBlockedEvent extends DomainEvent<{
  listingId: string;
  from: string;
  to: string;
  nights: number;
}> {}

/**
 * Nights no outside event blocks any more were freed: their event moved or disappeared, or its calendar was unlinked.
 * From the first night to the last freed (YYYY-MM-DD), and how many; a night the host blocked stays the host's (feature 96).
 */
export class ImportedNightsReleasedEvent extends DomainEvent<{
  listingId: string;
  from: string;
  to: string;
  nights: number;
}> {}

/**
 * An imported event shares a night with a confirmed booking of the listing, so the booking stands and its host is told (feature 97).
 * Recorded once for the calendar, the event's UID and the booking, ever: `id` is the conflict's identity, born here and kept for that key.
 * `from` is the event's first night and `to` the day after its last (YYYY-MM-DD). The host's listing and the booking are named by id.
 */
export class CalendarConflictFoundEvent extends DomainEvent<{
  id: string;
  listingId: string;
  hostId: string;
  bookingId: string;
  url: string;
  uid: string;
  from: string;
  to: string;
}> {}

/**
 * An outside calendar the listing follows has gone six hours without a successful read, counted from its last one, or from when it was
 * linked when it never answered (the calendar-sync-health storm). Recorded once per outage: `id` is the outage's identity, born here. `url`
 * is the calendar's address, `reason` why its last fetch failed, `lastAnsweredAt` when it last answered (an ISO instant), null if never.
 */
export class OutsideCalendarStoppedAnsweringEvent extends DomainEvent<{
  id: string;
  listingId: string;
  hostId: string;
  url: string;
  reason: OutsideCalendarFailure;
  lastAnsweredAt: string | null;
}> {}

/**
 * An outside calendar that had stopped answering was read again: the first success after an outage (the calendar-sync-health storm).
 * `id` is this fact's own identity, born here; `reason` is why its fetches had failed, and `lastAnsweredAt` when it answered, an ISO instant.
 */
export class OutsideCalendarAnsweringAgainEvent extends DomainEvent<{
  id: string;
  listingId: string;
  hostId: string;
  url: string;
  reason: OutsideCalendarFailure;
  lastAnsweredAt: string;
}> {}

/**
 * The channel manager closed nights of the listing, a unit of a hotel's room type (the hotel-distribution storm): kept apart from the
 * host's blocks, as imported nights are, and opened by the channel manager only. `nights` are YYYY-MM-DD, in date order: those newly closed.
 */
export class NightsClosedByChannelEvent extends DomainEvent<{ listingId: string; nights: string[] }> {}

/** The channel manager opened nights of the listing it had closed (the hotel-distribution storm): YYYY-MM-DD, in date order. */
export class NightsOpenedByChannelEvent extends DomainEvent<{ listingId: string; nights: string[] }> {}

/**
 * The restrictions of some nights of the listing were set (the hotel-distribution storm), by its host or by the channel manager: the
 * nights set, YYYY-MM-DD in date order, each with the least number of nights of a stay arriving that night (null for none), and whether
 * it is closed to arrival and to departure.
 */
export class NightRestrictionsSetEvent extends DomainEvent<{
  listingId: string;
  nights: { date: string; minNightsFromArrival: number | null; closedToArrival: boolean; closedToDeparture: boolean }[];
}> {}
