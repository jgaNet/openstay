import { DomainEvent } from '@Architecture/Domain';

/** What a hold's fact carries: the hold, the listing it is on, the traveller who holds the nights, and the stay as asked. */
export interface HoldFactPayload {
  holdId: string;
  listingId: string;
  travellerId: string;
}

/** A traveller holds the nights of a stay until `expiresAt`: nobody else can take them until then (ADR 24). */
export interface NightsHeldPayload extends HoldFactPayload {
  from: string;
  to: string;
  expiresAt: string;
}

export class NightsHeldEvent extends DomainEvent<NightsHeldPayload> {}

/** A traveller released a hold: its nights are free at once (ADR 24). */
export class HoldReleasedEvent extends DomainEvent<HoldFactPayload> {}

/** A traveller booked a stay that shares a night with the hold: the hold is used up, and its booking holds the nights (ADR 24). */
export class HoldUsedEvent extends DomainEvent<HoldFactPayload> {}
