import { DomainEvent } from '@Architecture/Domain';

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
