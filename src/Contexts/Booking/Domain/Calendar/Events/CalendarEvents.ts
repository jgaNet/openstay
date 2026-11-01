import { DomainEvent } from '@Architecture/Domain';

/** What a calendar's fact carries: the listing, and the range of nights it concerns as the host asked for it. */
export interface NightsFactPayload {
  listingId: string;
  from: string;
  to: string;
}

/** The host blocked nights of a listing: nobody can book them. Recorded only when a night was not blocked before. */
export class NightsBlockedEvent extends DomainEvent<NightsFactPayload> {}

/** The host freed nights of a listing. Recorded only when a night was blocked before. */
export class NightsUnblockedEvent extends DomainEvent<NightsFactPayload> {}

/** A booking took nights of a listing: nobody else can book them, and the host cannot block them (ADR 7). */
export interface NightsTakenPayload extends NightsFactPayload {
  bookingId: string;
}

export class NightsTakenEvent extends DomainEvent<NightsTakenPayload> {}

/** A booking gave up the nights it held, because its request was declined or expired: nobody holds them any more (ADR 8). */
export interface NightsReleasedPayload extends NightsFactPayload {
  bookingId: string;
}

export class NightsReleasedEvent extends DomainEvent<NightsReleasedPayload> {}
