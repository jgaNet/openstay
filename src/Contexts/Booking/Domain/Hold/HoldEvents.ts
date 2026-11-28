import { DomainEvent } from '@Architecture/Domain';

/**
 * A traveller holds the nights of a stay at a listing, from `checkIn` to the day before `checkOut` (YYYY-MM-DD), until
 * `expiresAt` (an ISO instant). The calendar records that it took them, in the same transaction.
 */
export class NightsHeldEvent extends DomainEvent<{
  holdId: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}> {}

/** The traveller released their hold before its time: its nights are free again, which the calendar records. */
export class HoldReleasedEvent extends DomainEvent<{ holdId: string; listingId: string; travellerId: string }> {}

/** The traveller booked a stay that shares a night with their hold: the hold is used up, and its nights freed. */
export class HoldUsedEvent extends DomainEvent<{
  holdId: string;
  listingId: string;
  travellerId: string;
  bookingId: string;
}> {}
