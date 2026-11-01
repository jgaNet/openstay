import { DomainEvent } from '@Architecture/Domain';

/** A host set how soon, and how far ahead, a stay at a listing may start: a quote given from now on reads it. */
export class BookingWindowSetEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  minNoticeDays: number;
  maxAdvanceDays: number;
}> {}
