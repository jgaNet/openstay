import { DomainEvent } from '@Architecture/Domain';

/** The facts of one hold, as every hold event names them: its id, its listing, its traveller and its stay. */
export interface HoldFacts {
  holdId: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
}

/** A traveller held the nights of a stay until `expiresAt`: nobody else can take them meanwhile. */
export class NightsHeldEvent extends DomainEvent<HoldFacts & { guests: number; expiresAt: string }> {}

/** A traveller released a hold while it ran: its nights are free at once. */
export class HoldReleasedEvent extends DomainEvent<HoldFacts> {}

/** A traveller booked a stay that shares a night with their hold: the hold is used up, and its other nights are freed. */
export class HoldUsedEvent extends DomainEvent<HoldFacts & { bookingId: string }> {}
